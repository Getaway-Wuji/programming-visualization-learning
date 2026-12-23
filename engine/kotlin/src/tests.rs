use super::*;
fn meter() -> budget::Meter {
    budget::Meter::new()
}
fn req(body: &str) -> J {
    json!({"language":"kotlin","version":"1.0.0","edition":"1.9.0","runId":"local-test","sourceRevision":"alpha","operation":"execute","source":format!("fun main(){{{body}}}"),"input":""})
}
fn run(q: &J) -> J {
    serde_json::from_slice(&execute(q.to_string().as_bytes(), "test", &mut meter()).unwrap())
        .unwrap()
}
fn limit(q: &J, over: bool, code: &str) {
    let v = run(q);
    if over {
        assert_eq!(v["diagnostic"]["code"], code, "{:?}", v["diagnostic"])
    } else {
        assert_eq!(v["status"], "completed", "{:?}", v["diagnostic"])
    }
}
#[test]
fn syntax_and_type_limits() {
    for n in 63..=65 {
        limit(
            &req(&format!("val n={}1{}", "(".repeat(n), ")".repeat(n))),
            n > 64,
            "E_DEPTH_LIMIT",
        );
        limit(
            &req(&format!("val n={}1", "1+".repeat(n))),
            n > 64,
            "E_DEPTH_LIMIT",
        );
    }
    for n in 31..=33 {
        let mut q = req("");
        q["source"] = json!(format!(
            "{}{}",
            (1..n)
                .map(|i| format!("fun f{i}(){{}}\n"))
                .collect::<String>(),
            q["source"].as_str().unwrap()
        ));
        limit(&q, n > 32, "E_FUNCTION_LIMIT");
        q["source"] = json!(format!(
            "fun count(n:Int):Int{{return if(n==0) 0 else count(n-1)}}\nfun main(){{println(count({}))}}",
            n - 2
        ));
        limit(&q, n > 32, "E_STACK_LIMIT");
    }
    for n in 7..=9 {
        let mut q = req("");
        q["source"] = json!(format!(
            "fun f({}){{}}\nfun main(){{f({})}}",
            (0..n)
                .map(|i| format!("x{i}:Int"))
                .collect::<Vec<_>>()
                .join(","),
            vec!["0"; n].join(",")
        ));
        limit(&q, n > 8, "E_ARITY")
    }
    for n in 255..=257 {
        limit(
            &req(&format!("val a=mutableListOf({})", vec!["0"; n].join(","))),
            n > 256,
            "E_LIST_LIMIT",
        )
    }
}
#[test]
fn codec_bounds() {
    for n in 31..=33 {
        let s = format!("{}0{}", "[".repeat(n), "]".repeat(n));
        assert_eq!(
            codec::decode(s.as_bytes(), &mut meter(), 65536).is_ok(),
            n <= 32
        )
    }
    for n in 32767..=32769 {
        let mut q = req("");
        let head = "fun main(){}//页";
        q["source"] = json!(format!("{head}{}", "x".repeat(n - head.len())));
        assert_eq!(
            decode(q.to_string().as_bytes(), &mut meter()).err(),
            (n > 32768).then_some("E_SOURCE_LIMIT")
        );
    }
    for n in 255..=257 {
        let mut q = req("");
        q["input"] = json!("😀".repeat(n / 4) + &"X".repeat(n % 4));
        assert_eq!(
            decode(q.to_string().as_bytes(), &mut meter()).err(),
            (n > 256).then_some("E_INPUT_LIMIT")
        )
    }
    for n in 65535..=65537 {
        let mut q = req("");
        let diff = n - q.to_string().len();
        q["source"] = json!("\n".repeat(diff / 2) + &" ".repeat(diff % 2) + "fun main(){}");
        let b = q.to_string();
        assert_eq!(b.len(), n);
        assert_eq!(
            decode(b.as_bytes(), &mut meter()).err(),
            (n > 65536).then_some("E_REQUEST_LIMIT")
        )
    }
}
#[test]
fn exact_meter_and_deadline() {
    for units in 999999..=1000001 {
        let mut m = meter();
        assert_eq!(fuel(&mut m, units - 4096).is_ok(), units <= 1000000)
    }
    for now in 999..=1001 {
        let mut m = meter();
        let mut clock = 0;
        m.set_clock(
            1000,
            Box::new(move || {
                let x = clock;
                clock = now;
                x
            }),
        );
        assert_eq!(m.check_commit().is_ok(), now < 1000)
    }
    for n in 255..=257 {
        let mut m = meter();
        let t = syntax::parse("fun main(){1}", &mut m).unwrap();
        let mut total = Totals::default();
        let mut vm = runtime::Vm {
            m: &mut m,
            a: &t,
            depth: n - 1,
            input: "",
            totals: &mut total,
            tape: Tape::start(true),
            frames: vec![],
            scopes: vec![],
        };
        assert_eq!(vm.eval(1).is_ok(), n <= 256)
    }
}
#[test]
fn atomic_cost() {
    for d in -1isize..=1 {
        for key in ["steps", "objects", "live", "trace", "result"] {
            let mut total = Totals::default();
            let mut tape = Tape::start(true);
            let mut m = meter();
            let over = d > 0;
            let status = match key {
                "steps" => {
                    total.steps = 19999usize.wrapping_add_signed(d);
                    "E_STEP_LIMIT"
                }
                "objects" => {
                    total.objects = 4095usize.wrapping_add_signed(d);
                    tape.allocated = 1;
                    "E_OBJECT_LIMIT"
                }
                "live" => {
                    tape.live = trace::LIVE.wrapping_add_signed(d);
                    "E_MEMORY_LIMIT"
                }
                "trace" => {
                    let mut probe = Tape::start(true);
                    let old = probe.bytes;
                    probe
                        .commit(&mut meter(), &mut Totals::default(), 1, "value", vec![])
                        .unwrap();
                    tape.bytes = (trace::TRACE - trace::RESERVE - (probe.bytes - old))
                        .wrapping_add_signed(d);
                    "E_RESULT_LIMIT"
                }
                _ => {
                    assert_eq!(
                        cap(
                            trace::RESULT.wrapping_add_signed(d),
                            trace::RESULT,
                            "E_RESULT_LIMIT"
                        )
                        .is_err(),
                        over
                    );
                    continue;
                }
            };
            let prev = total.steps;
            let result = tape.commit(&mut m, &mut total, 1, "value", vec![]);
            assert_eq!(result.err().map(|e| e.0), over.then_some(status));
            if over {
                tape.rollback();
                assert_eq!(tape.state, trace::initial());
                assert_eq!(total.steps, prev)
            }
        }
    }
    for n in 16383..=16385 {
        limit(
            &req(&format!("println(\"{}\")", "a".repeat(n - 1))),
            n > 16384,
            "E_OUTPUT_LIMIT",
        )
    }
}
#[test]
fn cumulative() {
    let mut q = req("println(1)");
    q.as_object_mut().unwrap().remove("input");
    q["operation"] = json!("judge");
    q["profile"] = json!("kotlin-lesson-055.exercise");
    q["reviewCase"] = json!(3);
    let mut tree = syntax::parse(q["source"].as_str().unwrap(), &mut meter()).unwrap();
    tree.check(&mut meter()).unwrap();
    let tests = cases(&q).unwrap();
    let need = num(&run(&q)["usage"]["steps"]);
    for spare in [need, need - 1, need / 2] {
        let mut m = meter();
        let mut totals = Totals {
            steps: 20000 - spare,
            ..Default::default()
        };
        let mut out = json!({"status":"completed"});
        run_cases(&q, &tests, &tree, &mut m, &mut totals, &mut out);
        assert_eq!(totals.steps, 20000);
        assert_eq!(
            out["status"],
            if spare == need {
                "completed"
            } else {
                "limited"
            }
        );
        if spare == need / 2 {
            assert_eq!(out["judgement"]["unrun"], json!([3]))
        }
    }
}
