use serde_json::{Value as J, json};
mod syntax;
use syntax::*;
type Code = &'static str;
type R<T> = Result<T, (Code, usize, usize)>;
#[cfg(test)]
const LIMITS: &str = include_str!("../../../../tests/fixtures/csharp/limits.json");
fn over(key: &str, n: usize) -> Result<(), Code> {
    match key {
        "sourceBytes" if n > 32768 => Err("E_SOURCE_LIMIT"),
        "requestBytes" if n > 65536 => Err("E_REQUEST_LIMIT"),
        "inputBytes" if n > 256 => Err("E_INPUT_LIMIT"),
        "identifierChars" if n > 64 => Err("E_NAME_LIMIT"),
        "tokens" if n > 8192 => Err("E_TOKEN_LIMIT"),
        "syntaxDepth" if n > 64 => Err("E_DEPTH_LIMIT"),
        "evaluationDepth" if n > 256 => Err("E_EVAL_LIMIT"),
        "methods" if n > 32 => Err("E_METHOD_LIMIT"),
        "parameters" if n > 8 => Err("E_PARAM_LIMIT"),
        "frames" if n > 32 => Err("E_STACK_LIMIT"),
        "arrayLength" if n > 262144 => Err("E_ARRAY_LIMIT"),
        "liveBytes" if n > 1048576 => Err("E_MEMORY_LIMIT"),
        "objects" if n > 4096 => Err("E_OBJECT_LIMIT"),
        "steps" if n > 20000 => Err("E_STEP_LIMIT"),
        "fuel" if n > 1000000 => Err("E_FUEL_LIMIT"),
        "outputBytes" if n > 16384 => Err("E_OUTPUT_LIMIT"),
        "traceBytes" if n > 8388608 => Err("E_TRACE_LIMIT"),
        "resultBytes" if n > 16777216 => Err("E_RESULT_LIMIT"),
        "wasmPages" if n > 2048 => Err("E_WASM_LIMIT"),
        "deadlineMs" if n >= 1000 => Err("E_DEADLINE"),
        _ => Ok(()),
    }
}
#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "clock")]
unsafe extern "C" {
    fn elapsed() -> f64;
}
fn tick(fuel: &mut usize, n: usize) -> Result<(), Code> {
    *fuel += n;
    over("fuel", *fuel)?;
    #[cfg(target_arch = "wasm32")]
    if unsafe { elapsed() } >= 1000.0 {
        return Err("E_DEADLINE");
    }
    Ok(())
}
mod check;
mod run;
use run::Usage;
const BANK: &str = include_str!("../../../../shared/contracts/csharp-profiles-1.1.0.json");
fn diagnose((code, a, b): (Code, usize, usize), phase: Code) -> (Code, J) {
    let limited = code.ends_with("_LIMIT") || code == "E_DEADLINE";
    (
        if limited { "limited" } else { "error" },
        json!({"code":code,"phase":if limited{"limit"}else{phase},"byteRange":{"start":a,"end":b},"detail":code.trim_start_matches("E_")}),
    )
}
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Request {
    version: String,
    language: String,
    edition: String,
    run_id: String,
    source_revision: String,
    source: String,
    operation: String,
    input: Option<String>,
    profile: Option<String>,
    review_case: Option<usize>,
}
fn execute(req: &Request, raw: &str, response: &mut J, usage: &mut Usage) -> R<Option<String>> {
    let invalid = ("E_REQUEST", 0, 0);
    let s = &req.source;
    if req.version != "1.0.0" || req.language != "csharp" || req.edition != "9" {
        return Err(("E_VERSION", 0, 0));
    }
    for (key, n) in [
        ("requestBytes", raw.len()),
        ("sourceBytes", s.len()),
        ("inputBytes", req.input.as_ref().map_or(0, String::len)),
    ] {
        over(key, n).map_err(|e| (e, 0, 0))?
    }
    if req.run_id.len() != 36
        || !req.run_id.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
        || !(1..=96).contains(&req.source_revision.len())
        || !req.source_revision.bytes().all(|b| (32..127).contains(&b))
    {
        return Err(invalid);
    }
    let analyze = req.operation == "analyze";
    let judge = req.operation == "judge";
    if !(analyze || judge || req.operation == "execute")
        || req.input.is_some() != (req.operation == "execute")
        || req.profile.is_some() != judge
        || req.review_case.is_some() != judge
        || serde_json::from_str::<J>(raw)
            .unwrap()
            .as_object()
            .unwrap()
            .values()
            .any(J::is_null)
    {
        return Err(invalid);
    }
    let bank: J = serde_json::from_str(BANK).unwrap();
    let profile = req.profile.as_deref().unwrap_or("");
    let item = &bank["profiles"][profile];
    if judge
        && item["cases"]
            .as_array()
            .is_none_or(|xs| req.review_case.unwrap() >= xs.len())
    {
        return Err(invalid);
    }
    let program = parse(s, &mut usage.fuel)?;
    response["nodeMap"] = json!(program.nodes);
    let table = check::check(&program)?;
    if analyze {
        let mapped = program.reason.is_empty();
        let nodes: Vec<_> = if mapped {
            program.nodes.iter().map(|n|json!({"blockId":format!("cs-{}",n["id"]),"nodeId":n["id"],"byteRange":n["byteRange"]})).collect()
        } else {
            vec![]
        };
        response["edit"] = json!({"entry":program.entry,"mappable":mapped,"reason":if mapped{J::Null}else{json!(program.reason)},"nodes":nodes});
        return Ok(None);
    }
    if !judge {
        let (row, replay) = run::run(
            &table,
            req.input.as_ref().unwrap(),
            usage,
            None,
            0,
            "",
            true,
        );
        response["status"] = row["status"].clone();
        response["diagnostic"] = row["diagnostic"].clone();
        return Ok(replay);
    }
    let review = req.review_case.unwrap();
    let mut cases = vec![];
    let mut replay = None;
    let mut passed = true;
    for (i, test) in item["cases"].as_array().unwrap().iter().enumerate() {
        let (row, trace) = run::run(
            &table,
            test["input"].as_str().unwrap(),
            usage,
            Some(test),
            i,
            item["require"].as_str().unwrap(),
            i == review,
        );
        if i == review {
            replay = trace
        }
        passed &= row["passed"] == true;
        let limited = row["status"] == "limited";
        if limited {
            response["status"] = json!("limited");
            response["diagnostic"] = row["diagnostic"].clone()
        }
        cases.push(row);
        if limited {
            break;
        }
    }
    response["judgement"] = json!({"profile":profile,"reviewCase":review,"complete":response["status"]=="completed","passed":passed,"cases":cases});
    Ok(replay)
}
pub fn dispatch(raw: &str, build: &str) -> String {
    let mut u = Usage::default();
    let mut response = json!({"version":"1.0.0","language":"csharp","edition":"9","operation":"execute","buildId":build,"identity":{"runId":"","sourceRevision":""},"status":"completed","diagnostic":null,"nodeMap":[],"edit":null,"judgement":null,"replay":null,"usage":null});
    let result = if let Ok(req) = serde_json::from_str::<Request>(raw) {
        response["identity"] = json!({"runId":req.run_id,"sourceRevision":req.source_revision});
        response["operation"] = json!(req.operation);
        execute(&req, raw, &mut response, &mut u)
    } else {
        Err(("E_REQUEST", 0, 0))
    };
    let replay = match result {
        Ok(v) => v,
        Err(e) => {
            let (st, diag) = diagnose(e, "static");
            response["status"] = json!(st);
            response["diagnostic"] = diag;
            None
        }
    };
    let mut trace = replay.as_deref().unwrap_or("null");
    let mut charged = false;
    loop {
        response["usage"] = json!(u);
        let mut out = response.to_string();
        let pos = out.find("\"replay\":null").unwrap() + 9;
        let size = out.len() + trace.len() - 4;
        let guard = if !charged {
            charged = true;
            over("resultBytes", size).and_then(|_| tick(&mut u.fuel, size.div_ceil(128)))
        } else {
            Ok(())
        };
        if let Err(e) = guard {
            let (st, diag) = diagnose((e, 0, 0), "limit");
            response["status"] = json!(st);
            response["diagnostic"] = diag;
            response["judgement"] = J::Null;
            response["edit"] = J::Null;
            trace = "null";
            continue;
        }
        if u.result_bytes == size && response["usage"]["fuel"] == u.fuel {
            out.replace_range(pos..pos + 4, trace);
            return out;
        }
        u.result_bytes = size;
    }
}
#[cfg(target_arch = "wasm32")]
mod abi {
    use std::cell::RefCell;
    thread_local! {static IO:RefCell<Vec<u8>>=const{RefCell::new(Vec::new())};}
    #[unsafe(no_mangle)]
    pub extern "C" fn prepare(n: usize) -> *mut u8 {
        IO.with_borrow_mut(|v| {
            if n > 65600 {
                return std::ptr::null_mut();
            }
            v.resize(n, 0);
            v.as_mut_ptr()
        })
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn evaluate() -> usize {
        IO.with_borrow_mut(|v| {
            let text = std::str::from_utf8(v).unwrap_or("");
            let (build, raw) = text.split_at_checked(64).unwrap_or(("", ""));
            *v = super::dispatch(raw, build).into_bytes();
            v.len()
        })
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn result() -> *const u8 {
        IO.with_borrow(|v| v.as_ptr())
    }
}

#[cfg(test)]
mod tests;
