use super::*;
fn invoke(s: &str, input: &str) -> J {
    let q = json!({"version":"1.0.0","language":"csharp","edition":"9","runId":"00000000-0000-4000-8000-000000000001","sourceRevision":"test","source":s,"input":input,"operation":"execute"});
    let raw = dispatch(&q.to_string(), &"a".repeat(64));
    let r: J = serde_json::from_str(&raw).unwrap();
    assert_eq!(r["usage"]["resultBytes"], raw.len());
    r
}
#[test]
fn every_meter() {
    let limits: J = serde_json::from_str(LIMITS).unwrap();
    for l in &limits["bounds"].as_array().unwrap()[..20] {
        let key = l["key"].as_str().unwrap();
        for value in l["points"].as_array().unwrap() {
            let n = value.as_u64().unwrap() as usize;
            let pass =
                n < l["limit"].as_u64().unwrap() as usize + usize::from(l["inclusive"] == true);
            let got = over(key, n);
            println!("{key} {n} {got:?}");
            assert_eq!(got.is_ok(), pass);
            if let Err(e) = got {
                assert_eq!(l["failure"], e)
            }
        }
    }
}
#[test]
fn stable_clock() {
    let r = invoke("while(true){}", "");
    assert_eq!(r["usage"]["steps"], 20000);
    assert_eq!(r["diagnostic"]["code"], "E_STEP_LIMIT");
    assert_eq!(
        r["replay"]["trace"]["steps"].as_array().unwrap().len(),
        20000
    )
}
#[test]
fn fuel() {
    for i in [1, 10, 4096] {
        let mut f = 1000000 - i;
        tick(&mut f, i).unwrap();
        assert_eq!(tick(&mut f, 1), Err("E_FUEL_LIMIT"))
    }
    assert_eq!(
        parse("int a;", &mut 999999).err().unwrap().0,
        "E_FUEL_LIMIT"
    )
}
#[test]
fn all_vectors() {
    let vectors: J = serde_json::from_str(include_str!(
        "../../../../tests/fixtures/csharp/vectors.json"
    ))
    .unwrap();
    for v in vectors.as_array().unwrap() {
        let r = invoke(v["source"].as_str().unwrap(), v["input"].as_str().unwrap());
        assert_eq!(r["diagnostic"]["code"], v["diagnostic"], "{}", v["id"]);
        if v["stage"] == "ok" {
            let mut state = r["replay"]["trace"]["initialState"].clone();
            for step in r["replay"]["trace"]["steps"].as_array().unwrap() {
                for p in step["changes"].as_array().unwrap() {
                    assert_eq!(
                        run::put(&mut state, p[0].as_str().unwrap(), p[2].clone()),
                        p[1]
                    )
                }
            }
            assert_eq!(state["output"], v["stdout"])
        }
    }
}
#[test]
fn rejects_duplicate_keys() {
    assert!(dispatch(r#"{"version":"1","version":"1"}"#, "").contains("E_REQUEST"));
}

#[test]
fn net_label_keeps_the_difference_through_chained_concatenation() {
    let judge = |body: &str| {
        let source = format!(
            "using System;\nint a=int.Parse(Console.ReadLine());\nint b=int.Parse(Console.ReadLine());\n{body}"
        );
        let q = json!({"version":"1.0.0","language":"csharp","edition":"9",
            "runId":"00000000-0000-4000-8000-000000000001","sourceRevision":"net",
            "operation":"judge","source":source,"profile":"csharp.exercise.j03","reviewCase":2});
        let r: J = serde_json::from_str(&dispatch(&q.to_string(), &"a".repeat(64))).unwrap();
        assert_eq!(
            r["judgement"]["complete"], true,
            "{body}: {}",
            r["diagnostic"]
        );
        r["judgement"]["passed"].as_bool().unwrap()
    };
    assert!(judge(r#"Console.WriteLine("净"+(a-b));"#));
    assert!(judge(r#"Console.Write("净"+(a-b)+"\n");"#));
    assert!(judge(
        r#"string label="净"+(a-b); Console.Write(label+"\n");"#
    ));
    assert!(!judge(r#"Console.WriteLine("净"+a+"-"+b);"#));
    assert!(!judge(
        r#"int diff=a-b; Console.Write("净"); Console.WriteLine(diff);"#
    ));
}
