//! Kotlin teaching subset. One metered request per fresh WASM instance.
include!(concat!(env!("OUT_DIR"), "/common.rs"));
use serde_json::{Value as J, json, value::RawValue};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use syntax::{Id, Tree};
use trace::{Tape, Totals, cap};
mod check;
mod runtime;
mod syntax;
mod trace;
type Code = &'static str;
type R<T> = Result<T, Fault>;
#[derive(Debug, Clone, Copy)]
struct Fault(Code, usize, usize, Id);
fn num(v: &J) -> usize {
    v.as_u64().unwrap() as usize
}
fn control(e: budget::BudgetError) -> Fault {
    Fault(
        match e {
            budget::BudgetError::Deadline { .. } => "E_DEADLINE",
            budget::BudgetError::Cancelled => "E_CANCELLED",
            _ => "E_FUEL_LIMIT",
        },
        0,
        0,
        0,
    )
}
fn fuel(m: &mut budget::Meter, n: usize) -> R<()> {
    m.charge(n).map_err(control)
}
fn hash(b: &[u8]) -> String {
    format!("{:x}", Sha256::digest(b))
}
impl Fault {
    fn status(self) -> Code {
        if self.0.ends_with("_LIMIT") || self.0 == "E_DEADLINE" {
            "limited"
        } else {
            "error"
        }
    }
    fn diag(self) -> J {
        let (reason, next) = match self.0 {
            "E_ENTRY" => ("入口须为唯一的无参 main", "保留一个 fun main()，不返回值"),
            "E_TYPE" => ("表达式类型与此处要求不符", "检查标注、运算两侧及可空标记"),
            "E_NULLABLE" => ("接收者可能为 null", "改用 ?. 或先判断稳定的 val"),
            "E_IMMUTABLE" => ("只读绑定不能重新赋值", "用 var 保存要改写的值"),
            "E_READ_ONLY" => ("List 视图不开放写入", "通过原 MutableList 修改"),
            "E_LITERAL" => ("整数写法或范围无效", "改用十进制 Int，例如 23"),
            "E_NAME" => ("名字未定义或同层重复", "检查拼写与声明所在的花括号"),
            "E_RETURN" => ("返回值与函数约定不符", "检查末句 return 和标注的类型"),
            "E_BRANCH" => ("作为值的条件缺少完整分支", "补齐 else 并检查两侧类型"),
            "E_BOUNDS" => ("列表下标越界", "从 0 开始，最后一个下标是 size - 1"),
            "E_DIV_ZERO" => ("除数不能为零", "换一组输入或先判断除数"),
            "E_ARITY" => ("参数数量不符", "核对函数签名及参数上限"),
            "E_UNSUPPORTED" => ("超出本课执行子集", "保留原稿，参考本课可运行语法"),
            "E_LEX" => ("无法识别字符或转义", "核对双引号、反斜线与半角符号"),
            "E_SYNTAX" => ("语句结构不完整", "核对括号、换行和等号右侧"),
            "E_STACK_LIMIT" => ("调用超过 32 帧", "检查递归出口，先输入 1"),
            "E_STEP_LIMIT" => ("累计步骤超过两万", "检查循环条件与变量更新"),
            "E_OUTPUT_LIMIT" => ("输出超过 16384 字节", "减少循环中的输出"),
            "E_RESULT_LIMIT" => ("回放或结果超出体积限制", "减少重复输出或缩短列表"),
            "E_MEMORY_LIMIT" => ("活数据过大", "缩短字符串或缩小作用域"),
            "E_DEADLINE" => ("运行超过时限", "缩小循环区间后重试"),
            _ => ("超过本课资源限额", "减少嵌套、输入、调用或循环次数"),
        };
        let stage = match self.0 {
            "E_LEX" => "lex",
            "E_SYNTAX" | "E_LITERAL" => "syntax",
            "E_DIV_ZERO" | "E_BOUNDS" => "execute",
            _ if self.status() == "limited" => "budget",
            _ => "static",
        };
        json!({"code":self.0,"stage":stage,"byteRange":{"start":self.1,"end":self.2},"nodeId":(self.3!=0).then_some(self.3),"reason":reason,"nextInput":next})
    }
}
fn decode(buf: &[u8], m: &mut budget::Meter) -> Result<J, Code> {
    if buf.len() > 65536 {
        return Err("E_REQUEST_LIMIT");
    }
    let q = codec::decode(buf, m, 65536).map_err(|err| match err {
        codec::CodecError::Budget(e) => control(e).0,
        _ => "E_REQUEST_INVALID",
    })?;
    let bad = "E_REQUEST_INVALID";
    if q["language"] != "kotlin" {
        return Err(bad);
    }
    if q["version"] != "1.0.0" || q["edition"] != "1.9.0" {
        return Err("E_VERSION_UNSUPPORTED");
    }
    for k in ["runId", "sourceRevision"] {
        let t = q[k].as_str().ok_or(bad)?;
        if !(1..=96).contains(&t.len())
            || !t
                .bytes()
                .all(|x| x.is_ascii_alphanumeric() || b"-_.".contains(&x))
        {
            return Err(bad);
        }
    }
    if q["source"].as_str().ok_or(bad)?.len() > 32768 {
        return Err("E_SOURCE_LIMIT");
    }
    let count = match q["operation"].as_str() {
        Some("analyze") => 7,
        Some("execute") => {
            if q["input"].as_str().ok_or(bad)?.len() > 256 {
                return Err("E_INPUT_LIMIT");
            }
            8
        }
        Some("judge")
            if q["profile"].is_string() && q["reviewCase"].as_u64().is_some_and(|v| v < 6) =>
        {
            9
        }
        _ => return Err(bad),
    };
    if q.as_object().unwrap().len() != count {
        return Err(bad);
    }
    Ok(q)
}
const BANK: &str = include_str!("../../../shared/contracts/kotlin-profiles-1.1.0.json");
fn cases(q: &J) -> Result<Vec<J>, Code> {
    if q["operation"] == "judge" {
        let bank: J = serde_json::from_str(BANK).unwrap();
        let group = bank[q["profile"].as_str().unwrap()]
            .as_array()
            .cloned()
            .ok_or("E_PROFILE_UNKNOWN")?;
        if num(&q["reviewCase"]) >= group.len() {
            return Err("E_REQUEST_INVALID");
        }
        Ok(group)
    } else {
        Ok(vec![json!({"input":q["input"]})])
    }
}
fn run_cases(
    q: &J,
    tests: &[J],
    tree: &Tree,
    m: &mut budget::Meter,
    total: &mut Totals,
    out: &mut J,
) -> Option<Box<RawValue>> {
    let mut replay = None;
    let mut rows = vec![];
    let mut passed = true;
    for (ix, test) in tests.iter().enumerate() {
        let keep = ix == q["reviewCase"].as_u64().unwrap_or(0) as usize;
        let (start_steps, start_objects, start_output, start_fuel) =
            (total.steps, total.objects, total.output, m.used());
        let mut vm = runtime::Vm {
            a: tree,
            m,
            totals: total,
            input: test["input"].as_str().unwrap(),
            depth: 0,
            frames: vec![],
            scopes: vec![],
            tape: Tape::start(keep),
        };
        let mut err = fuel(vm.m, 1).and_then(|_| vm.run()).err();
        if let Some(e) = err {
            vm.tape.rollback();
            if e.status() == "error" {
                vm.tape.set("status", json!("error"));
                vm.tape.set("diagnostic", e.diag());
                if let Err(f) = vm.tape.commit(vm.m, vm.totals, e.3, "error", vec![]) {
                    vm.tape.rollback();
                    err = Some(f)
                }
            }
        }
        let mut tape = vm.tape;
        let status = err.map_or("completed", Fault::status);
        let diag = err.map_or(J::Null, Fault::diag);
        let terminal_bytes = json!({"cursor":tape.count,"status":status,"diagnostic":diag})
            .to_string()
            .len();
        if keep {
            replay = Some(tape.finish(status, &diag))
        }
        tape.bytes += terminal_bytes;
        total.bytes += terminal_bytes;
        if q["operation"] == "judge" {
            let ok = err.is_none()
                && test["stdout"] == tape.state["stdout"]
                && test["consumedBytes"] == tape.state["inputCursor"]
                && test["events"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .all(|x| tape.events.contains(x.as_str().unwrap()));
            passed &= ok;
            rows.push(json!({"index":ix,"stdout":tape.state["stdout"],"inputCursor":tape.state["inputCursor"],"events":tape.events,"passed":ok,"status":status,"diagnostic":diag,
 "usage":{"steps":total.steps-start_steps,"objects":total.objects-start_objects,"output":total.output-start_output,"fuel":m.used()-start_fuel,"peak":tape.peak,"traceBytes":tape.bytes}}));
        }
        if err.is_some() {
            out["status"] = json!(status);
            out["diagnostic"] = diag;
            if status == "limited" {
                break;
            }
        }
    }
    if q["operation"] == "judge" {
        out["judgement"] = json!({"profile":q["profile"],"reviewCase":q["reviewCase"],"unrun":(rows.len()..tests.len()).collect::<Vec<_>>(),"cases":rows,"passed":passed&&rows.len()==tests.len()})
    }
    replay
}
pub fn execute(buf: &[u8], build: &str, m: &mut budget::Meter) -> Result<Vec<u8>, Code> {
    let q = decode(buf, m)?;
    let tests = cases(&q)?;
    let s = q["source"].as_str().unwrap();
    let mut total = Totals::default();
    let mut out = json!({"version":q["version"],"language":"kotlin","edition":q["edition"],"buildId":build,"operation":q["operation"],
 "identity":{"runId":q["runId"],"sourceRevision":q["sourceRevision"],"sourceSha256":hash(s.as_bytes()),"wireHash":hash(buf)},
 "status":"completed","diagnostic":null,"nodeMap":[],"analysis":null,"judgement":null,"replay":null});
    let mut replay = None;
    let parsed = syntax::parse(s, m).and_then(|mut t| {
        let checked = t.check(m);
        out["nodeMap"] = t.map();
        checked?;
        Ok(t)
    });
    match parsed {
        Ok(t) => {
            out["analysis"] = json!({"status":if t.mapped{"mapped"}else{"code-only"},"reason":if t.mapped{""}else{"含白名单外的语法或注释，源码保留，积木未同步"}});
            if q["operation"] != "analyze" {
                replay = run_cases(&q, &tests, &t, m, &mut total, &mut out)
            }
        }
        Err(f) => {
            out["analysis"] = json!({"status":if f.0=="E_UNSUPPORTED"{"unsupported"}else{"invalid"},"reason":f.diag()["reason"]});
            out["status"] = json!(f.status());
            out["diagnostic"] = f.diag()
        }
    }
    let trace = replay.as_ref().map_or(0, |r| r.get().len());
    let mut result = Vec::new();
    out["usage"] = json!({"steps":total.steps,"fuel":m.used(),"objects":total.objects,"output":total.output,"peak":total.peak,"requestBytes":buf.len(),"traceBytes":trace,"resultBytes":0,"elapsedMicros":m.elapsed_micros().unwrap_or(0)});
    let metadata = serde_json::to_vec(&out).unwrap().len();
    cap(
        metadata + trace + trace::RESERVE,
        trace::RESULT,
        "E_RESULT_LIMIT",
    )
    .map_err(|f| f.0)?;
    if m.failure().is_none() {
        fuel(m, metadata.div_ceil(64)).map_err(|f| f.0)?
    }
    out["usage"]["fuel"] = json!(m.used());
    let mut values: BTreeMap<String, Box<RawValue>> = out
        .as_object()
        .unwrap()
        .iter()
        .map(|(k, v)| (k.clone(), serde_json::value::to_raw_value(v).unwrap()))
        .collect();
    if let Some(r) = replay {
        values.insert("replay".to_owned(), r);
    }
    let mut size = 0;
    loop {
        let old = size;
        result.clear();
        serde_json::to_writer(&mut result, &values).unwrap();
        size = result.len();
        if old == size {
            break;
        }
        out["usage"]["resultBytes"] = json!(size);
        values.insert(
            "usage".to_owned(),
            serde_json::value::to_raw_value(&out["usage"]).unwrap(),
        );
    }
    if !matches!(m.failure(), Some(budget::BudgetError::Fuel { .. })) {
        m.check_commit().map_err(|e| control(e).0)?
    }
    Ok(result)
}
#[cfg(target_arch = "wasm32")]
mod bridge {
    use super::*;
    use std::cell::RefCell;
    #[link(wasm_import_module = "env")]
    unsafe extern "C" {
        fn now() -> f64;
    }
    thread_local! {
    static INBOX:RefCell<Vec<u8>>=RefCell::new(vec![0;65536+64]);
    static OUT:RefCell<Vec<u8>>=const{RefCell::new(Vec::new())};
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn inbox() -> *mut u8 {
        INBOX.with_borrow_mut(|v| v.as_mut_ptr())
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn output_len() -> usize {
        OUT.with_borrow(Vec::len)
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn execute_kotlin(len: usize, remaining: u32) -> *const u8 {
        let mut m = budget::Meter::new();
        // The worker imports only performance.now, with no access to the program.
        m.set_clock(remaining.into(), Box::new(|| unsafe { now() as u64 }));
        let response = INBOX.with_borrow(|v| {
            if len > 65536 {
                return Err("E_REQUEST_LIMIT");
            }
            let id = std::str::from_utf8(&v[..64]).map_err(|_| "E_MODULE_LOAD")?;
            execute(&v[64..64 + len], id, &mut m)
        });
        OUT.with_borrow_mut(|o| {
            *o = response.unwrap_or_else(|e| e.as_bytes().to_vec());
            o.as_ptr()
        })
    }
}
#[cfg(test)]
mod tests;
