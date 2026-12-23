use super::*;
fn request(src: &str, input: &str) -> J {
    json!({"version":"1.0.0","language":"go","edition":"1.22","intBits":32,"source":src,"runId":"t","sourceRevision":"a","operation":"execute","input":input})
}
fn reply(v: J) -> J {
    serde_json::from_slice(&execute(&serde_json::to_vec(&v).unwrap())).unwrap()
}
fn run(s: &str) -> J {
    reply(request(
        &format!("package main\nimport \"fmt\"\nfunc main(){{{s}}}"),
        "",
    ))
}
fn assert_out(s: &str, expect: &str) {
    let x = run(s);
    assert_eq!(x["status"], "completed", "{}", x["diagnostic"]);
    assert_eq!(
        x["replay"]["terminal"]["outputBytes"],
        json!(expect.as_bytes())
    )
}
#[test]
fn originals() {
    let list: J =
        serde_json::from_str(include_str!("../../../tests/fixtures/go/vectors.json")).unwrap();
    for v in list.as_array().unwrap() {
        let x = reply(request(
            v["source"].as_str().unwrap(),
            v["input"].as_str().unwrap(),
        ));
        assert_eq!(x["status"], v["status"], "{}", v["id"]);
        let d = &x["diagnostic"];
        assert_eq!(d["code"], v["diagnostic"], "{}", v["id"]);
        if !d.is_null() {
            assert_eq!(d["phase"], v["phase"]);
            assert_eq!(d["range"]["start"], v["bytes"][0]);
            assert_eq!(d["range"]["end"], v["bytes"][1]);
        }
        if !x["replay"].is_null() {
            assert_eq!(
                x["replay"]["terminal"]["outputBytes"],
                json!(v["stdout"].as_str().unwrap().as_bytes())
            );
        }
    }
}
#[test]
fn arbitrary() {
    assert_out(
        "a:=[2]int{7,9}; i:=1; a[i],i,a[i] = 5,0,4; fmt.Println(i,a[1])",
        "0 4\n",
    );
    assert_out(
        "a:=[1]int{7}; b:=a[:]; c:=[1]int{8}; b,b[0]=c[:],9; fmt.Println(a[0],b[0])",
        "9 8\n",
    );
    assert_out(
        "a:=[2]int{3,7}; b:=a[1:]; b=append(b,4); b[0]=5; fmt.Println(a[1],b[0],b[1])",
        "7 5 4\n",
    );
    assert_out(
        "a:=[3]int{1,2,3}; b:=a[1:2]; b=append(b,9); fmt.Println(a[2],b[0])",
        "9 2\n",
    );
    assert_out(
        "x:=1; {x,y:=x+2,x;fmt.Println(x,y)};fmt.Println(x)",
        "3 1\n1\n",
    );
    assert_out(
        "x:=byte(255);x++; fmt.Println(x, -13%5, 2+2*4, len(\"🙂\"))",
        "0 -3 10 4\n",
    );
    assert_out(
        "s:=\"☕\";fmt.Println(s[1],len(s[:2]),false && s[9]>1)",
        "152 2 false\n",
    );
    assert_out(
        "const a = 2147483647 * 2147483647;fmt.Println(a / 2147483647)",
        "2147483647\n",
    );
    assert_out("i:=0;for ; i<3; i++{};fmt.Println(i)", "3\n");
    assert_out("v:=1; x:=0; v,x=v+1,v;fmt.Println(v,x)", "2 1\n");
    let v = run("a:=[2]int{7,9}; i:=2; a[0],a[i]=1,2; fmt.Println(a[1])");
    assert_eq!(v["diagnostic"]["code"], "E_BOUNDS");
    assert_eq!(
        v["replay"]["terminal"]["objects"]["1"]["data"],
        json!([7, 9])
    );
    let v = reply(request(
        "package main\nimport \"fmt\"\nfunc f() []int{a:=[2]int{7,4};if true {return a[:]};return a[:]}\nfunc main(){x:=f();fmt.Println(x[1])}",
        "",
    ));
    assert_eq!(v["replay"]["terminal"]["outputBytes"], json!([52, 10]));
}
#[test]
fn wire() {
    let v = request("package main\nfunc main(){}", "");
    let s = v.to_string();
    for b in [
        s.replacen('{', "{\"input\":\"x\",", 1).into_bytes(),
        vec![0xff],
        br#"{"input":"\ud888"}"#.to_vec(),
    ] {
        assert_eq!(execute(&b), invalid("E_PROTOCOL_INVALID"))
    }
    for (k, t) in [
        ("unknown", J::Null),
        ("language", json!("mysql")),
        ("reviewCase", json!(4)),
        ("sourceRevision", json!("-!")),
        ("input", json!(0)),
        ("runId", json!("")),
        ("source", J::Null),
    ] {
        let mut x = v.clone();
        x[k] = t;
        assert_eq!(reply(x)["transport"], "E_PROTOCOL_INVALID")
    }
    for k in ["version", "edition", "intBits"] {
        let mut x = v.clone();
        x[k] = if k == "intBits" {
            json!(64)
        } else {
            json!("3.0")
        };
        assert_eq!(reply(x)["transport"], "E_VERSION_UNSUPPORTED")
    }
    let mut x = v.clone();
    x.as_object_mut().unwrap().remove("source");
    assert_eq!(reply(x)["transport"], "E_PROTOCOL_INVALID");
}
#[test]
fn payload_limits() {
    for n in [32767, 32768, 32769] {
        let mut s = "package main\nfunc main(){} //".to_owned();
        s.push_str(&"x".repeat(n - s.len()));
        let z = reply(request(&s, ""));
        if n <= 32768 {
            assert_eq!(z["status"], "completed")
        } else {
            assert_eq!(z["transport"], "E_SOURCE_LIMIT")
        }
    }
    for n in [65535, 65536, 65537] {
        let mut v = request("package main\nfunc main(){} //", "");
        let gap = n - v.to_string().len();
        v["source"] = json!(format!(
            "{}{}{}",
            v["source"].as_str().unwrap(),
            "\\".repeat(gap / 2),
            "a".repeat(gap % 2)
        ));
        assert_eq!(v.to_string().len(), n);
        let z = reply(v);
        if n <= 65536 {
            assert_eq!(z["status"], "completed")
        } else {
            assert_eq!(z["transport"], "E_REQUEST_LIMIT")
        }
    }
    for n in [255, 256, 257] {
        let z = reply(request(
            "package main\nimport \"fmt\"\nfunc main(){var x int;fmt.Scan(&x);fmt.Println(x)}",
            &format!("{}9", " ".repeat(n - 1)),
        ));
        if n <= 256 {
            assert_eq!(z["status"], "completed")
        } else {
            assert_eq!(z["transport"], "E_INPUT_LIMIT")
        }
    }
}
#[test]
fn parse_limits() {
    for n in [8191, 8192, 8193] {
        let z = reply(request(
            &format!("package main\nfunc main(){{{}}}", ";".repeat(n - 10)),
            "",
        ));
        if n <= 8192 {
            assert_eq!(z["status"], "completed")
        } else {
            assert_eq!(z["diagnostic"]["code"], "E_TOKEN_LIMIT")
        }
    }
    for n in [63usize, 64, 65] {
        let z = reply(request(
            &format!(
                "package main\nfunc main(){}{}",
                "{".repeat(n),
                "}".repeat(n)
            ),
            "",
        ));
        if n <= 64 {
            assert_eq!(z["status"], "completed")
        } else {
            assert_eq!(z["diagnostic"]["code"], "E_DEPTH_LIMIT")
        }
        let z = run(&format!("a:=[{n}]int{{}};fmt.Println(len(a))"));
        if n <= 64 {
            assert_eq!(z["status"], "completed")
        } else {
            assert_eq!(z["diagnostic"]["code"], "E_ARRAY_LIMIT")
        }
        let z = run(&format!(
            "a:=[{}]int{{}};b:=a[:];b=append(b,7);fmt.Println(len(b))",
            n - 1
        ));
        if n <= 64 {
            assert_eq!(z["status"], "completed")
        } else {
            assert_eq!(z["diagnostic"]["code"], "E_ARRAY_LIMIT")
        }
        let z = run(&format!("x:={};fmt.Println(x)", "1+".repeat(n - 3) + "1"));
        if n <= 64 {
            assert_eq!(z["status"], "completed")
        } else {
            assert_eq!(z["diagnostic"]["code"], "E_DEPTH_LIMIT")
        }
    }
    for n in [255usize, 256, 257] {
        let b = Big::from(1) << (n - 1);
        let z = run(&format!("fmt.Println({b}=={b})"));
        if n <= 256 {
            assert_eq!(z["status"], "completed")
        } else {
            assert_eq!(z["diagnostic"]["code"], "E_CONST_LIMIT")
        }
    }
}
#[test]
fn shared_output() {
    for n in [4096, 4097] {
        let src = format!(
            "package main\nimport \"fmt\"\nfunc main(){{fmt.Println(\"{}\")}}",
            "a".repeat(n - 1)
        );
        let mut v = request(&src, "");
        v.as_object_mut().unwrap().remove("input");
        v["operation"] = json!("judge");
        v["profile"] = json!("go-ms-1-3.judge.v1");
        v["reviewCase"] = json!(3);
        let z = reply(v);
        assert_eq!(z["judgement"]["cases"].as_array().unwrap().len(), 4);
        if n == 4096 {
            assert_eq!(z["usage"]["outputBytes"], 16384);
            assert_eq!(z["judgement"]["complete"], true)
        } else {
            assert_eq!(z["diagnostic"]["code"], "E_OUTPUT_LIMIT");
            assert_eq!(z["usage"]["outputBytes"], 12291);
            assert_eq!(z["judgement"]["complete"], false);
            assert_eq!(z["replay"]["terminal"]["outputBytes"], json!([]))
        }
    }
}
#[test]
fn internal_meters() {
    for (l, c) in [
        (256, "E_EVAL_LIMIT"),
        (32, "E_STACK_LIMIT"),
        (20000, "E_STEP_LIMIT"),
        (1000000, "E_FUEL_LIMIT"),
        (4096, "E_OBJECT_LIMIT"),
        (1048576, "E_MEMORY_LIMIT"),
        (16384, "E_OUTPUT_LIMIT"),
        (16777216, "E_RESULT_LIMIT"),
        (2048, "E_WASM_MEMORY"),
    ] {
        for n in [l - 1, l, l + 1] {
            assert_eq!(
                bound(n, l, c, (0, 0)).err().map(|e| e.0),
                (n > l).then_some(c)
            )
        }
    }
    let mut m = Meter {
        end: 1.,
        ..Default::default()
    };
    m.cost(999999, (0, 0)).unwrap();
    m.cost(1, (0, 0)).unwrap();
    assert_eq!(m.cost(1, (0, 0)).unwrap_err().0, "E_FUEL_LIMIT");
    let v = run("s:=\"xy\";for {s=s+s};fmt.Println(s)");
    assert!(matches!(
        v["diagnostic"]["code"].as_str(),
        Some("E_MEMORY_LIMIT" | "E_RESULT_LIMIT" | "E_FUEL_LIMIT")
    ));
    let v = run("a:=[1]int{1}; b:=a;for {b=a};fmt.Println(b[0])");
    assert_eq!(v["diagnostic"]["code"], "E_OBJECT_LIMIT");
}

thread_local! {
 static STATES:std::cell::RefCell<Option<Vec<J>>> =const{std::cell::RefCell::new(None)};
}
pub fn capture(f: impl FnOnce() -> J) {
    STATES.with(|s| {
        if let Some(v) = &mut *s.borrow_mut() {
            v.push(f())
        }
    })
}
#[test]
fn materialized_states() {
    let list: J =
        serde_json::from_str(include_str!("../../../tests/fixtures/go/vectors.json")).unwrap();
    let mut states = Map::new();
    for v in list.as_array().unwrap() {
        if matches!(v["id"].as_str(), Some("G088" | "G089")) || v["phase"] == "static" {
            continue;
        }
        STATES.with(|s| s.replace(Some(vec![])));
        let x = reply(request(
            v["source"].as_str().unwrap(),
            v["input"].as_str().unwrap(),
        ));
        let observed = STATES.with(|s| s.replace(None)).unwrap();
        if observed.is_empty() {
            assert!(x["replay"].is_null());
            continue;
        }
        let mut current = observed[0].clone();
        let replay = &x["replay"];
        assert_eq!(replay["initial"], current);
        for (step, next) in replay["steps"]
            .as_array()
            .unwrap()
            .iter()
            .zip(&observed[1..])
        {
            for c in step["changes"].as_array().unwrap() {
                let key = c["key"].as_str().unwrap();
                let component = &mut current[c["component"].as_str().unwrap()];
                if key.is_empty() {
                    assert_eq!(*component, c["before"]);
                    *component = c["after"].clone()
                } else if c["component"] == "outputBytes" {
                    component
                        .as_array_mut()
                        .unwrap()
                        .extend(c["after"].as_array().unwrap().clone())
                } else {
                    assert_eq!(component[key], c["before"]);
                    if c["after"].is_null() {
                        component.as_object_mut().unwrap().remove(key);
                    } else {
                        component[key] = c["after"].clone()
                    }
                }
            }
            assert_eq!(&current, next)
        }
        assert_eq!(current, replay["terminal"]);
        states.insert(v["id"].as_str().unwrap(), observed);
    }
    if let Ok(file) = std::env::var("GO_STATE_DUMP") {
        std::fs::write(file, serde_json::to_vec(&states).unwrap()).unwrap()
    }
}
#[test]
fn targeted() {
    let v = reply(request(
        "package main\nimport \"fmt\"\nfunc f() [2]int { return [2]int{8,3} }\nfunc i() int{return 1}\nfunc main(){fmt.Println(f()[i()])}",
        "",
    ));
    assert_eq!(v["replay"]["terminal"]["outputBytes"], json!([51, 10]));
    let v = reply(request(
        "package main\nimport \"fmt\"\nfunc main(){var n int;fmt.Scan(&n);fmt.Println(n)}",
        "\u{b}-7",
    ));
    assert_eq!(v["replay"]["terminal"]["outputBytes"], json!([45, 55, 10]));
}
