use num_bigint::BigInt as Big;
use num_traits::{ToPrimitive, Zero};
use serde::{Deserialize, Serialize};
use serde_json::{Value as J, json};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap as Map, BTreeSet as Set};
use std::rc::Rc;

mod check;
mod syntax;
mod vm;
use check::*;
use syntax::*;
type P = (usize, usize);
type R<T> = Result<T, Fault>;
#[derive(Debug, Clone, Copy)]
struct Fault(&'static str, P);
fn fail<T>(code: &'static str, p: P) -> R<T> {
    Err(Fault(code, p))
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
enum T {
    #[default]
    Void,
    Int,
    Byte,
    Rune,
    Num,
    Char,
    Bool,
    Str,
    Arr(usize),
    Slice,
    Pair,
}
use T::*;
impl T {
    fn typed(self) -> T {
        match self {
            Num => Int,
            Char => Rune,
            t => t,
        }
    }
    fn numeric(self) -> bool {
        matches!(self, Int | Byte | Rune | Num | Char)
    }
    fn label(self) -> String {
        match self {
            Arr(n) => format!("[{n}]int"),
            Slice => "[]int".into(),
            t => format!("{t:?}").to_lowercase(),
        }
    }
}
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
enum V {
    N(Big),
    B(bool),
    S(Rc<Vec<u8>>),
    A(usize),
    Window(usize, usize, usize, usize),
}
use V::*;
impl V {
    fn num(&self) -> &Big {
        if let N(n) = self { n } else { unreachable!() }
    }
    fn index(&self) -> usize {
        self.num().to_usize().unwrap_or(usize::MAX)
    }
    fn val(&self) -> i32 {
        self.num().to_i32().unwrap()
    }
    fn live(&self) -> usize {
        match self {
            B(_) => 1,
            S(s) => 8 + s.len(),
            Window(..) => 16,
            A(_) => 0,
            N(_) => 4,
        }
    }
}
fn number(n: impl Into<Big>) -> V {
    N(n.into())
}
fn bound(n: usize, l: usize, code: &'static str, p: P) -> R<()> {
    if n > l { fail(code, p) } else { Ok(()) }
}
#[cfg(target_arch = "wasm32")]
#[wasm_bindgen::prelude::wasm_bindgen]
extern "C" {
    #[wasm_bindgen::prelude::wasm_bindgen(js_namespace = performance)]
    fn now() -> f64;
}
#[cfg(not(target_arch = "wasm32"))]
fn now() -> f64 {
    0.
}
#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Meter {
    source_bytes: usize,
    request_bytes: usize,
    input_bytes: usize,
    steps: usize,
    fuel: usize,
    max_depth: usize,
    max_frames: usize,
    peak_live_bytes: usize,
    objects: usize,
    output_bytes: usize,
    trace_bytes: usize,
    wasm_pages: usize,
    #[serde(skip)]
    end: f64,
    #[serde(skip)]
    reserve: usize,
}
impl Meter {
    fn cost(&mut self, mut n: usize, p: P) -> R<()> {
        loop {
            let c = n.min(1024);
            bound(self.fuel + c, 1000000, "E_FUEL_LIMIT", p)?;
            self.fuel += c;
            if now() >= self.end {
                return fail("E_DEADLINE", p);
            }
            if c == n {
                return Ok(());
            }
            n -= c
        }
    }
}

fn limited(s: &str) -> bool {
    s.ends_with("_LIMIT") || s == "E_DEADLINE"
}
fn nearest(g: &Tree, p: P) -> I {
    g.a.iter()
        .enumerate()
        .skip(1)
        .filter(|(_, n)| n.p.0 <= p.0 && n.p.1 >= p.1)
        .min_by_key(|(_, n)| n.p.1 - n.p.0)
        .map_or(0, |v| v.0)
}
fn range(g: &Tree, i: I) -> P {
    g[i].p
}
fn diag(src: &str, f: Fault, g: Option<&Tree>, runtime: bool) -> J {
    let Fault(code, (a, b)) = f;
    let (msg, hint) = match code {
        "E_NAME" => (
            "名称在这里不可见",
            "检查拼写、声明的花括号范围和 fmt 导入。",
        ),
        "E_UNUSED" => ("导入或局部变量没有被读取", "删除它，或在输出中使用它。"),
        "E_TYPE" => ("类型不匹配", "检查两边的类型，数字转换请显式写出目标类型。"),
        "E_NO_NEW" => ("同一层没有新变量", "只更新已有读数时改用 =。"),
        "E_DUPLICATE" => ("同一层重复声明了名字", "更换重名的标识符，或用赋值。"),
        "E_CONST_WRITE" => ("常量不可修改", "用 var 定义要更新的值。"),
        "E_CONST_RANGE" => (
            "常量超出目标类型范围",
            "检查 int 的 32 位边界和 byte 的 0 至 255。",
        ),
        "E_INDEX_CONST" => ("固定下标或区间不合法", "检查长度、上下界和初始化元素数。"),
        "E_BOUNDS" => ("下标超出当前长度", "试试下标 0，并确认它小于 len。"),
        "E_SLICE" => ("切分超出容量或区间逆序", "先试 [:]，再逐个修改边界。"),
        "E_STRING_WRITE" => ("字符串的字节不能写入", "用拼接生成新字符串。"),
        "E_INPUT_RANGE" => ("输入超出 int 范围", "试试 12 或 -1。"),
        "E_INPUT_EOF" => ("输入数据已经读完", "在输入框补充一个整数。"),
        "E_INPUT_TOKEN" => ("需要规范十进整数", "试试 12，去掉前导零和单位。"),
        "E_SCAN_TARGET" => (
            "Scan 的目标不是可写的整数地址",
            "先声明 var n int，再传 &n。",
        ),
        "E_FORMAT" => (
            "格式和参数不匹配",
            "每个 %d 或 %c 对应一个整数，百分号写 %% 。",
        ),
        "E_OUTPUT_UTF8" => (
            "输出含不完整的 UTF-8 序列",
            "按完整码点切分，或直接打印字节数值。",
        ),
        "E_DIV_CONST" | "E_DIV_ZERO" => ("除数或模数是零", "先用 if 排除零。"),
        "E_ARITY" => ("值的数量不符", "核对参数、返回值和赋值目标的个数。"),
        "E_RETURN" => ("有路径没有返回结果", "为剩余分支补上 return。"),
        "E_ENTRY" => (
            "入口不符合要求",
            "保留 package main 和一个无参无返回的 main。",
        ),
        "E_IMPORT" => (
            "教学环境只允许原名导入 fmt",
            "去掉其他导入，用虚拟输入代替系统访问。",
        ),
        "E_UNSUPPORTED" => ("这项语法只供阅读", "改用本课支持的变量、函数和循环。"),
        "E_LEX" => ("无法识别字符或字面量", "检查引号、转义和字符个数。"),
        "E_SYNTAX" => (
            "语句没有按预期结束",
            "检查括号、分号和当前位置之前的表达式。",
        ),
        _ => (
            "已达到教学环境资源限制",
            "缩小数据、循环次数或递归深度后重试。",
        ),
    };
    let before = &src[..a];
    let r = json!({"start":a,"end":b,"line":before.matches('\n').count()+1,"column":before.rsplit('\n').next().unwrap().chars().count()+1});
    json!({"code":code,"phase":if limited(code){"budget"}else if runtime{"runtime"}else{"static"},"nodeId":g.map(|t|nearest(t,(a,b))).filter(|&i|i!=0),"range":r,"message":msg,"hint":hint})
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Request {
    language: String,
    edition: String,
    int_bits: u8,
    version: String,
    run_id: String,
    source_revision: String,
    operation: String,
    source: String,
    input: Option<String>,
    profile: Option<String>,
    review_case: Option<usize>,
}
fn invalid(code: &str) -> Vec<u8> {
    serde_json::to_vec(&json!({"transport":code})).unwrap()
}
fn pages() -> usize {
    #[cfg(target_arch = "wasm32")]
    {
        core::arch::wasm32::memory_size(0)
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        0
    }
}
fn valid_id(s: &str) -> bool {
    (1..=64).contains(&s.len())
        && s.bytes()
            .all(|x| x.is_ascii_alphanumeric() || b"._-".contains(&x))
}
fn targets(j: usize) -> &'static [&'static str] {
    match j {
        0 => &["scan", "updatedOutput"],
        1 => &["logic"],
        2 => &["stringIndex"],
        3 => &["divide", "decimal"],
        4 => &["swap"],
        5 => &["slice", "len", "cap"],
        6 => &["range", "branch"],
        7 => &["copyAndView"],
        8 => &["rune", "character"],
        9 => &["ifTrue", "ifFalse"],
        10 => &["loop", "accumulate"],
        11 => &["spread"],
        12 => &["recursive", "baseReturn"],
        13 => &["threeInFunction"],
        _ => &[],
    }
}
fn mapping(g: &Tree) -> (Vec<J>, J) {
    let mut ok = g.funcs.len() == 1 && !g.comments;
    let nodes=g.a.iter().enumerate().skip(1).map(|(id,n)|{
 let supported=match n.tag{
 "func"=>n.s=="main","assign"=>n.t==Arr(1),"declare"=>n.t==Int,"call"=>n.s=="fmt.Println"&&n.k.len()==1&&g[n.k[0]].t.typed()==Int,
 "if"|"block"|"for"|"inc"=>true,"binary"|"unary"|"paren"|"literal"|"name"=>matches!(n.t,Int|Bool|Num)&&n.s!="_",_=>false};
 ok&=supported;
 json!({"id":id,"parent":n.parent,"kind":n.tag,"range":n.p,"type":if n.tag=="assign"{"void".into()}else{n.t.label()},"mappable":supported,"reason":(!supported).then_some("此节点需保留源码")})}).collect();
    (
        nodes,
        json!({"mappable":ok,"reason":(!ok).then_some(if g.comments{"注释需保留原稿"}else{"包含积木未覆盖的语句，保留原稿"})}),
    )
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn execute(bytes: &[u8]) -> Vec<u8> {
    let end = now() + 1000.;
    if bytes.len() > 65536 {
        return invalid("E_REQUEST_LIMIT");
    }
    let Ok(r) = serde_json::from_slice::<Request>(bytes) else {
        return invalid("E_PROTOCOL_INVALID");
    };
    let keys = serde_json::from_slice::<J>(bytes)
        .unwrap()
        .as_object()
        .unwrap()
        .len();
    if r.version != "1.0.0" || r.edition != "1.22" || r.int_bits != 32 {
        return invalid("E_VERSION_UNSUPPORTED");
    }
    if !valid_id(&r.run_id)
        || !valid_id(&r.source_revision)
        || r.language != "go"
        || !match r.operation.as_str() {
            "execute" => keys == 9 && r.input.is_some(),
            "analyze" => keys == 8,
            "judge" => keys == 10 && r.profile.is_some() && r.review_case.is_some_and(|x| x < 4),
            _ => false,
        }
    {
        return invalid("E_PROTOCOL_INVALID");
    }
    let src = &r.source;
    if src.len() > 32768 {
        return invalid("E_SOURCE_LIMIT");
    }
    let stdin = r.input.as_deref().unwrap_or("");
    if stdin.len() > 256 {
        return invalid("E_INPUT_LIMIT");
    }
    let judge = r.operation == "judge";
    let profiles: J =
        serde_json::from_str(include_str!("../../../shared/contracts/go-profiles.json")).unwrap();
    let q = profiles
        .as_array()
        .unwrap()
        .iter()
        .position(|x| x["profile"].as_str() == r.profile.as_deref());
    if judge && q.is_none() {
        return invalid("E_PROFILE_UNKNOWN");
    }
    let mut m = Meter {
        source_bytes: src.len(),
        request_bytes: bytes.len(),
        end,
        ..Default::default()
    };
    let mut status = "completed";
    let (mut error, mut judgement, mut replay, mut nodes, mut analysis) =
        (J::Null, J::Null, None, vec![], J::Null);
    let result = m
        .cost(src.len(), (0, 0))
        .and_then(|_| parse(src, &mut m))
        .and_then(|mut g| {
            check(&mut g, &mut m)?;
            Ok(g)
        });
    match result {
        Err(f) => {
            status = if limited(f.0) { "limited" } else { "error" };
            error = diag(src, f, None, false)
        }
        Ok(g) => {
            (nodes, analysis) = mapping(&g);
            m.reserve = serde_json::to_vec(&nodes).unwrap().len() + 128 * 1024;
            if r.operation != "analyze" {
                let mut cases = vec![];
                let mut features = Set::new();
                let mut passed = true;
                let qi = q.unwrap_or(0);
                let total = if judge {
                    4 + profiles[qi]["supplement"].as_array().unwrap().len()
                } else {
                    1
                };
                for index in 0..total {
                    let data = if index < 4 {
                        &profiles[qi]["cases"][index]
                    } else {
                        &profiles[qi]["supplement"][index - 4]
                    };
                    let input = if judge {
                        data["input"].as_str().unwrap()
                    } else {
                        stdin
                    };
                    m.input_bytes += input.len();
                    let saved = index == r.review_case.unwrap_or(0);
                    let res = vm::run(&g, &mut m, input, saved);
                    if saved {
                        replay = res.replay
                    }
                    let mut state = "completed";
                    let mut d = J::Null;
                    if let Some(f) = res.fault {
                        d = diag(src, f, Some(&g), true);
                        state = if limited(f.0) { "limited" } else { "error" };
                        if !judge || limited(f.0) {
                            error = d.clone();
                            status = state
                        }
                    }
                    if judge {
                        let matched = state == "completed"
                            && data["stdout"] == res.output
                            && input.as_bytes()[res.cursor..].iter().all(space);
                        passed &= matched;
                        features.extend(res.features.clone());
                        cases.push(json!({"index":index,"status":state,"stdout":res.output,"consumedBytes":res.cursor,"features":res.features,"diagnostic":d,"matched":matched}));
                        if status == "limited" {
                            break;
                        }
                    }
                }
                if judge {
                    let missing: Vec<_> = targets(qi)
                        .iter()
                        .filter(|&&x| {
                            if matches!(x, "swap" | "copyAndView") {
                                cases.iter().any(|c| {
                                    !c["features"].as_array().unwrap().iter().any(|v| v == x)
                                })
                            } else {
                                !features.contains(x)
                            }
                        })
                        .collect();
                    let done = cases.len() == total;
                    let supplement = cases.split_off(cases.len().min(4));
                    judgement = json!({"supplement":supplement,"profile":r.profile,"complete":done&&status!="limited","passed":passed&&done&&missing.is_empty(),"cases":cases,"reviewCase":r.review_case,"missing":missing})
                }
            }
        }
    }

    let response = json!({"version":r.version,"language":r.language,"edition":r.edition,"intBits":32,"runId":r.run_id,"sourceRevision":r.source_revision,"operation":r.operation,"sourceSha256":format!("{:x}",Sha256::digest(src)),"buildId":"go-1.22-i32-1.0.0","status":status,"diagnostic":error,"judgement":judgement,"analysis":analysis,"usage":m,"nodeMap":nodes});
    let mut out = serde_json::to_vec(&response).unwrap();
    out.pop();
    out.extend(b",\"replay\":");
    serde_json::to_writer(&mut out, &replay).unwrap();
    out.push(b'}');
    m.wasm_pages = pages();
    if m.wasm_pages > 0 {
        let pattern = b"\"wasmPages\":0";
        if let Some(pos) = out.windows(pattern.len()).position(|w| w == pattern) {
            out.splice(
                pos + pattern.len() - 1..pos + pattern.len(),
                m.wasm_pages.to_string().bytes(),
            );
        }
    }
    if out.len() > 16777216 {
        return invalid("E_RESULT_LIMIT");
    }
    out
}

#[cfg(test)]
mod tests;

fn space(c: &u8) -> bool {
    c.is_ascii_whitespace() || *c == 11
}
