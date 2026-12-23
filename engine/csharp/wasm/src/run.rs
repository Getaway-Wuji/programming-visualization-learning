use super::*;
use check::{Checked, math};

use std::collections::{BTreeMap, BTreeSet};

#[derive(Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    pub fuel: usize,
    pub steps: usize,
    peak_frames: usize,
    peak_live_bytes: usize,
    objects: usize,
    output_bytes: usize,
    trace_bytes: usize,
    pub result_bytes: usize,
}
#[derive(Clone, Default)]
struct Value {
    data: J,
    temp: usize,
    origin: String,
}
impl Value {
    fn raw(data: J) -> Self {
        Self {
            data,
            ..Self::default()
        }
    }
    fn int(&self) -> i32 {
        self.data.as_i64().unwrap() as i32
    }
    fn yes(&self) -> bool {
        self.data.as_bool() == Some(true)
    }
    fn text(&self) -> String {
        match &self.data {
            J::Null => String::new(),
            J::Bool(true) => "True".into(),
            J::Bool(false) => "False".into(),
            J::String(x) => x.clone(),
            x => x.to_string(),
        }
    }
}
fn bytes(j: &J) -> usize {
    4 + j.as_str().map_or(0, str::len)
}
fn initial() -> J {
    json!({"slots":{},"temps":{},"arrays":{},"frames":{},"allocator":{"frame":1,"scope":1,"slot":1,"object":1,"temp":1},"control":[0,"ready"],"inputOffset":0,"output":""})
}
pub(super) fn put(state: &mut J, path: &str, val: J) -> J {
    let mut parts = path.split('.').peekable();
    let mut obj = state;
    while let Some(k) = parts.next() {
        if parts.peek().is_none() {
            if let Some(xs) = obj.as_array_mut() {
                return std::mem::replace(&mut xs[k.parse::<usize>().unwrap()], val);
            }
            let map = obj.as_object_mut().unwrap();
            return if val.is_null() {
                map.remove(k)
            } else {
                map.insert(k.into(), val)
            }
            .unwrap_or_default();
        }
        obj = &mut obj[k];
    }
    unreachable!()
}
type Patch = Vec<(String, J)>;
enum Flow {
    Next,
    Break,
    Continue,
    Return(Value),
}
struct Machine<'a> {
    code: &'a Checked<'a>,
    state: J,
    steps: String,
    cps: String,
    cursor: usize,
    live: usize,
    usage: &'a mut Usage,
    input: &'a str,
    frames: Vec<usize>,
    depth: usize,
    features: Vec<J>,
    hits: BTreeSet<String>,
    reads: usize,
    ints: BTreeMap<usize, (i32, i32, bool, String)>,
    swap_before_output: Option<bool>,
    loaded: BTreeMap<usize, u8>,
    original: Option<usize>,
    copy: bool,
    review: bool,
}
impl Machine<'_> {
    fn fuel(&mut self, n: &Node, cost: usize) -> R<()> {
        tick(&mut self.usage.fuel, cost).map_err(|e| n.err(e))
    }
    fn next(&self, key: &str) -> usize {
        self.state["allocator"][key].as_u64().unwrap() as usize
    }
    fn bump(&self, p: &mut Patch, key: &str) -> usize {
        let id = self.next(key);
        p.push((format!("allocator.{key}"), json!(id + 1)));
        id
    }
    fn frame(&self) -> usize {
        *self.frames.last().unwrap()
    }
    fn scopes(&self) -> Vec<usize> {
        serde_json::from_value(self.state["frames"][self.frame().to_string()]["scopes"].clone())
            .unwrap()
    }
    fn lookup(&self, name: &str) -> String {
        self.state["slots"]
            .as_object()
            .unwrap()
            .iter()
            .find(|(_, v)| v["frame"] == self.frame() && v["name"] == name)
            .unwrap()
            .0
            .clone()
    }
    fn event(&mut self, n: &Node, kind: Code, info: J, mut p: Patch) -> R<()> {
        self.fuel(n, 1)?;
        n.guard("steps", self.usage.steps + 1)?;
        let seq = self.cursor + 1;
        p.push(("control".into(), json!([n.id, kind])));
        let mut changes = vec![];
        let mut live = self.live;
        for (path, value) in p {
            let prev = put(&mut self.state, &path, value.clone());
            let cost = |v: &J| {
                if v.is_null() {
                    0
                } else if path.starts_with("slots.") || path.starts_with("temps.") {
                    bytes(&v["value"])
                } else if path.starts_with("arrays.") {
                    v.as_array().map_or(0, |a| a.len() * 4)
                } else {
                    0
                }
            };
            live = live - cost(&prev) + cost(&value);
            changes.push((path, prev, value))
        }
        let result = (|| {
            n.guard("liveBytes", live)?;
            let encoded = serde_json::to_string(
                &json!({"seq":seq,"nodeId":n.id,"event":kind,"info":info,"changes":changes}),
            )
            .unwrap();
            let cp = if seq.is_multiple_of(128) {
                format!(",\"{seq}\":{}", self.state)
            } else {
                String::new()
            };
            let size = self.size() + encoded.len() + usize::from(seq > 1) + cp.len();
            n.guard("traceBytes", size)?;
            self.fuel(n, (encoded.len() + cp.len()).div_ceil(64))?;
            if seq > 1 {
                self.steps.push(',')
            }
            self.steps += &encoded;
            self.cps += &cp;
            Ok(())
        })();
        if let Err(e) = result {
            for (path, before, _) in changes.into_iter().rev() {
                put(&mut self.state, &path, before);
            }
            return Err(e);
        }
        self.live = live;
        self.usage.peak_live_bytes = self.usage.peak_live_bytes.max(live);
        self.cursor = seq;
        self.usage.steps += 1;
        if self.hits.insert(kind.into()) {
            self.features.push(json!([kind, n.id, seq]))
        }
        Ok(())
    }
    fn hit(&mut self, n: &Node, key: &str) {
        if self.hits.insert(key.into()) {
            self.features.push(json!([key, n.id, self.cursor]))
        }
    }
    fn size(&self) -> usize {
        self.steps.len()
            + self.cps.len()
            + initial().to_string().len()
            + r#"{"initialState":,"steps":[],"checkpoints":{},"completeness":"complete"}"#.len()
    }
    fn consume(&self, vals: &[Value]) -> Patch {
        vals.iter()
            .filter(|v| v.temp != 0)
            .map(|v| (format!("temps.{}", v.temp), J::Null))
            .collect()
    }
    fn emit(
        &mut self,
        n: &Node,
        event: Code,
        mut value: Value,
        args: &[Value],
        mut p: Patch,
    ) -> R<Value> {
        p.extend(self.consume(args));
        let id = self.bump(&mut p, "temp");
        let t = match event {
            "convert" => "string",
            "return" => self.code.types[n.id].as_str(),
            _ => &self.code.types[n.id],
        };
        p.push((
            format!("temps.{id}"),
            json!({"node":n.id,"type":t,"value":value.data,"origin":value.origin}),
        ));
        let info = json!({"op":if n.k=="literal"{""}else{&n.v},"args":args.iter().map(|x|x.temp).collect::<Vec<_>>(),"temp":id});
        self.event(
            n,
            if matches!(event, "literal" | "read") {
                "assign"
            } else {
                event
            },
            info,
            p,
        )?;
        value.temp = id;
        Ok(value)
    }
    fn scope(&mut self, n: &Node, enter: bool) -> R<()> {
        let mut scopes = self.scopes();
        let mut p = vec![];
        if enter {
            scopes.push(self.bump(&mut p, "scope"))
        } else {
            let scope = scopes.pop().unwrap();
            for (id, s) in self.state["slots"].as_object().unwrap() {
                if s["scope"] == scope {
                    p.push((format!("slots.{id}"), J::Null))
                }
            }
        }
        p.push((format!("frames.{}.scopes", self.frame()), json!(scopes)));
        self.event(
            n,
            if enter { "scope-enter" } else { "scope-exit" },
            J::Null,
            p,
        )
    }
    fn release(&mut self, n: &Node) -> R<()> {
        if self.state["arrays"].as_object().unwrap().is_empty() {
            return Ok(());
        }
        let mut p = vec![];
        for id in self.state["arrays"].as_object().unwrap().keys() {
            if !["slots", "temps"].iter().any(|k| {
                self.state[k].as_object().unwrap().values().any(|v| {
                    v["type"] == "int[]"
                        && v["value"].as_u64().is_some_and(|x| x.to_string() == *id)
                })
            }) {
                p.push((format!("arrays.{id}"), J::Null))
            }
        }
        if !p.is_empty() {
            self.event(n, "release", J::Null, p)?
        }
        Ok(())
    }
    fn declare(&mut self, n: &Node, t: &str, val: Option<&Value>) -> R<()> {
        let mut p = vec![];
        let id = self.bump(&mut p, "slot");
        let data = val.map(|v| &v.data);
        let origin = val.map_or("", |v| v.origin.as_str());
        p.push((format!("slots.{id}"),json!({"frame":self.frame(),"scope":self.scopes().last(),"name":n.v,"declaration":n.id,"type":t,"assigned":val.is_some(),"value":data,"origin":origin})));
        if let Some(v) = val {
            p.extend(self.consume(std::slice::from_ref(v)));
            if t == "int"
                && matches!(origin, "parse1" | "parse2")
                && !self.ints.values().any(|x| x.3 == origin)
            {
                self.ints
                    .insert(id, (v.int(), v.int(), false, origin.into()));
            }
        }
        self.event(n, "declare", json!({"from":val.map(|v|v.temp)}), p)
    }
    fn call(&mut self, n: &Node, f: &Node, args: &[Value]) -> R<Value> {
        n.guard("frames", self.frames.len() + 1)?;
        let mut p = vec![];
        let id = self.bump(&mut p, "frame");
        p.push((
            format!("frames.{id}"),
            json!({"method":f.id,"returnNode":n.id,"caller":self.frames.last(),"scopes":[]}),
        ));
        self.event(
            n,
            "call",
            json!({"args":args.iter().map(|v|v.temp).collect::<Vec<_>>()}),
            p,
        )?;
        self.frames.push(id);
        self.usage.peak_frames = self.usage.peak_frames.max(self.frames.len());
        self.scope(f, true)?;
        let (body, params) = f.kids.split_last().unwrap();
        for (param, arg) in params.iter().zip(args) {
            self.declare(param, &param.t, Some(arg))?
        }
        let mut ret = match self.stmt(body)? {
            Flow::Return(v) => v,
            _ => Value::default(),
        };
        self.scope(f, false)?;
        self.frames.pop();
        let p = vec![(format!("frames.{id}"), J::Null)];
        if self.frames.is_empty() {
            self.event(f, "return", J::Null, p)?;
            Ok(ret)
        } else {
            let old = ret.clone();
            ret.origin = "return".into();
            self.emit(n, "return", ret, &[old], p)
        }
    }
    fn stmt(&mut self, n: &Node) -> R<Flow> {
        self.fuel(n, 1)?;
        let k = &n.kids;
        let mut flow = Flow::Next;
        match n.k {
            "block" => {
                self.scope(n, true)?;
                for child in k {
                    flow = self.stmt(child)?;
                    if !matches!(flow, Flow::Next) {
                        break;
                    }
                }
                self.scope(n, false)?;
            }
            "jump" => {
                let v = if let Some(x) = k.first() {
                    self.expr(x, false)?
                } else {
                    Value::default()
                };
                self.event(n, "jump", json!({"op":n.v,"temp":v.temp}), vec![])?;
                flow = match n.v.as_str() {
                    "break" => Flow::Break,
                    "continue" => Flow::Continue,
                    _ => Flow::Return(v),
                }
            }
            "declare" => {
                let val = k.first().map(|c| self.expr(c, false)).transpose()?;
                self.declare(n, &self.code.types[n.id], val.as_ref())?
            }
            "assign" if k[0].k == "name" => {
                let id = self.lookup(&k[0].v);
                let v = self.expr(&k[1], false)?;
                let mut slot = self.state["slots"][&id].clone();
                slot["assigned"] = json!(true);
                slot["value"] = v.data.clone();
                slot["origin"] = json!(v.origin);
                let mut p = self.consume(std::slice::from_ref(&v));
                p.push((format!("slots.{id}"), slot));
                self.event(n, "assign", json!({"from":v.temp}), p)?;
                let slot_id = id.parse::<usize>().unwrap();
                if let Some(x) = self.ints.get_mut(&slot_id) {
                    x.1 = v.int();
                    x.2 = true;
                } else if matches!(v.origin.as_str(), "parse1" | "parse2")
                    && !self.ints.values().any(|x| x.3 == v.origin)
                {
                    self.ints
                        .insert(slot_id, (v.int(), v.int(), false, v.origin.clone()));
                }
            }
            "assign" => {
                let lhs = &k[0];
                let arr = self.expr(&lhs.kids[0], false)?;
                let i = self.expr(&lhs.kids[1], false)?;
                let v = self.expr(&k[1], false)?;
                let (id, pos) = self.index(lhs, &arr, &i)?;
                let mut p = self.consume(&[arr.clone(), i.clone(), v.clone()]);
                p.push((format!("arrays.{id}.{pos}"), v.data.clone()));
                let original = self.original.unwrap_or_default();
                let a = &self.state["arrays"][original.to_string()];
                let b = &self.state["arrays"][id.to_string()];
                let input: Vec<_> = self
                    .input
                    .lines()
                    .filter_map(|x| x.parse::<i32>().ok())
                    .collect();
                if input.len() == 4
                    && original != id
                    && a == b
                    && *a == json!(&input[..2])
                    && v.int() == input[2]
                    && pos as i32 == input[3]
                {
                    self.copy = true
                }
                if self.original.is_none() && b.as_array().is_some_and(|items| items.len() == 2) {
                    let mask = self.loaded.entry(id).or_default();
                    if (pos == 0 && v.origin == "parse1") || (pos == 1 && v.origin == "parse2") {
                        *mask |= 1 << pos
                    } else {
                        *mask &= !(1 << pos)
                    }
                    if *mask == 3 {
                        self.original = Some(id)
                    }
                }
                if id == original {
                    self.copy = false
                }
                self.event(
                    n,
                    "write-index",
                    json!({"object":id,"index":pos,"args":[arr.temp,i.temp,v.temp]}),
                    p,
                )?;
                if self.copy {
                    self.hit(n, "distinct-write")
                }
            }
            "invoke" => {
                let v = self.expr(&k[0], false)?;
                if v.temp != 0 {
                    self.event(n, "release", J::Null, self.consume(&[v]))?
                }
            }
            "if" => {
                let v = self.expr(&k[0], false)?;
                let yes = v.yes();
                self.event(n, "branch", json!(yes), self.consume(&[v]))?;
                if let Some(x) = k.get(if yes { 1 } else { 2 }) {
                    flow = self.stmt(x)?
                }
            }
            "while" | "for" => {
                let is_for = n.k == "for";
                if is_for {
                    self.scope(n, true)?;
                    self.stmt(&k[0])?;
                }
                loop {
                    let v = self.expr(&k[usize::from(is_for)], false)?;
                    let yes = v.yes();
                    self.event(n, "loop", json!(yes), self.consume(&[v]))?;
                    if !yes {
                        break;
                    }
                    match self.stmt(k.last().unwrap())? {
                        Flow::Break => break,
                        r @ Flow::Return(_) => {
                            flow = r;
                            break;
                        }
                        _ => {}
                    }
                    if is_for {
                        self.stmt(&k[2])?;
                    }
                }
                if is_for {
                    self.scope(n, false)?
                }
            }
            _ => unreachable!(),
        }
        self.release(n)?;
        Ok(flow)
    }
    fn index(&self, n: &Node, arr: &Value, i: &Value) -> R<(usize, usize)> {
        n.check(!arr.data.is_null(), "E_NULL")?;
        let id = arr.int() as usize;
        let pos = i.int() as usize;
        n.check(
            pos < self.state["arrays"][id.to_string()]
                .as_array()
                .unwrap()
                .len(),
            "E_INDEX",
        )?;
        Ok((id, pos))
    }
    fn expr(&mut self, n: &Node, checked: bool) -> R<Value> {
        self.depth += 1;
        n.guard("evaluationDepth", self.depth)?;
        self.fuel(n, 1)?;
        let v = self.inner(n, checked);
        self.depth -= 1;
        v
    }
    fn inner(&mut self, n: &Node, checked: bool) -> R<Value> {
        let k = &n.kids;
        let op = n.v.as_str();
        if n.k == "group" {
            return self.expr(
                &k[0],
                match op {
                    "checked" => true,
                    "unchecked" => false,
                    _ => checked,
                },
            );
        }
        let mut args = vec![];
        let mut p = vec![];
        if n.k == "conditional" {
            let cond = self.expr(&k[0], checked)?;
            let yes = cond.yes();
            self.event(n, "branch", json!(yes), self.consume(&[cond]))?;
            return self.expr(&k[if yes { 1 } else { 2 }], checked);
        }
        for c in k {
            let v = self.expr(c, checked)?;
            let stop = args.is_empty()
                && n.k == "binary"
                && (op == "&&" && !v.yes() || op == "||" && v.yes());
            args.push(v);
            if stop {
                break;
            }
        }
        let mut origin = String::new();
        let mut hit = "";
        let (event, data) = match n.k {
            "name" => {
                let id = self.lookup(op);
                let slot = &self.state["slots"][&id];
                origin = slot["origin"].as_str().unwrap().into();
                p.push((format!("slots.{id}"), slot.clone()));
                ("read", slot["value"].clone())
            }
            "literal" => (
                "literal",
                match n.t.as_str() {
                    "int" => json!(op.parse::<i32>().unwrap()),
                    "bool" => json!(op == "true"),
                    "string" => json!(op),
                    _ => J::Null,
                },
            ),
            "unary" => (
                "unary",
                if op == "!" {
                    json!(!args[0].yes())
                } else {
                    json!(math("-", 0, args[0].int(), checked).map_err(|e| n.err(e))?)
                },
            ),
            "binary" if self.code.types[n.id] == "string" => {
                for i in 0..2 {
                    if self.code.types[k[i].id] != "string" {
                        let mut val = Value::raw(json!(args[i].text()));
                        val.origin = args[i].origin.clone();
                        args[i] =
                            self.emit(n, "convert", val, std::slice::from_ref(&args[i]), vec![])?;
                    }
                }
                let text = args[0].text() + &args[1].text();
                n.guard(
                    "liveBytes",
                    self.live - args.iter().map(|v| bytes(&v.data)).sum::<usize>() + text.len() + 4,
                )?;
                if args
                    .iter()
                    .any(|v| matches!(v.origin.as_str(), "difference" | "concat-difference"))
                {
                    origin = "concat-difference".into()
                }
                ("binary", json!(text))
            }
            "binary" => {
                let a = &args[0];
                let z = match op {
                    "&&" | "||" => {
                        hit = "logical";
                        json!(args.last().unwrap().yes())
                    }
                    "==" | "!=" => json!((a.data == args[1].data) == (op == "==")),
                    "<" => json!(a.int() < args[1].int()),
                    ">" => json!(a.int() > args[1].int()),
                    "<=" => json!(a.int() <= args[1].int()),
                    ">=" => json!(a.int() >= args[1].int()),
                    _ => {
                        hit = match op {
                            "/" => "divide",
                            "%" => "mod",
                            "*" => "multiply",
                            _ => "int-op",
                        };
                        let z = math(op, a.int(), args[1].int(), checked).map_err(|e| n.err(e))?;
                        if op == "-" && a.origin == "parse1" && args[1].origin == "parse2" {
                            origin = "difference".into()
                        }
                        json!(z)
                    }
                };
                ("binary", z)
            }
            "array" | "new" => {
                let size = if n.k == "new" {
                    n.check(args[0].int() >= 0, "E_SIZE")?;
                    args[0].int() as usize
                } else {
                    args.len()
                };
                n.guard("arrayLength", size)?;
                n.guard("objects", self.usage.objects + 1)?;
                n.guard(
                    "liveBytes",
                    self.live - args.iter().map(|v| bytes(&v.data)).sum::<usize>() + size * 4 + 4,
                )?;
                self.fuel(n, size)?;
                let id = self.bump(&mut p, "object");
                let data = if n.k == "new" {
                    vec![json!(0); size]
                } else {
                    args.iter().map(|v| v.data.clone()).collect()
                };
                if args.len() == 2 && args[0].origin == "parse1" && args[1].origin == "parse2" {
                    self.original.get_or_insert(id);
                }
                p.push((format!("arrays.{id}"), J::Array(data)));
                ("alloc", json!(id))
            }
            "index" => {
                let (id, pos) = self.index(n, &args[0], &args[1])?;
                (
                    "read-index",
                    self.state["arrays"][id.to_string()][pos].clone(),
                )
            }
            "length" => {
                n.check(!args[0].data.is_null(), "E_NULL")?;
                (
                    "length",
                    json!(
                        self.state["arrays"][args[0].int().to_string()]
                            .as_array()
                            .unwrap()
                            .len()
                    ),
                )
            }
            "call" => match op {
                "Console.ReadLine" => {
                    let offset = self.state["inputOffset"].as_u64().unwrap() as usize;
                    let s = &self.input[offset..];
                    let end = s.find(['\r', '\n']).unwrap_or(s.len());
                    let next = offset
                        + end
                        + if s[end..].starts_with("\r\n") {
                            2
                        } else {
                            usize::from(end < s.len())
                        };
                    p.push(("inputOffset".into(), json!(next)));
                    self.reads += 1;
                    origin = format!("line{}", self.reads);
                    (
                        "input",
                        if s.is_empty() {
                            J::Null
                        } else {
                            json!(&s[..end])
                        },
                    )
                }
                "int.Parse" => {
                    let s = args[0]
                        .data
                        .as_str()
                        .ok_or(n.err("E_PARSE_NULL"))?
                        .trim_matches([' ', '\t']);
                    let digits = s.strip_prefix(['+', '-']).unwrap_or(s);
                    n.check(
                        !digits.is_empty() && digits.bytes().all(|c| c.is_ascii_digit()),
                        "E_FORMAT",
                    )?;
                    origin = args[0].origin.replace("line", "parse");
                    (
                        "parse",
                        json!(s.parse::<i32>().map_err(|_| n.err("E_PARSE_OVER"))?),
                    )
                }
                "Console.Write" | "Console.WriteLine" => {
                    let mut text = args[0].text();
                    if op.ends_with("Line") {
                        text.push('\n')
                    }
                    n.guard("outputBytes", self.usage.output_bytes + text.len())?;
                    let output = self.state["output"].as_str().unwrap().to_owned() + &text;
                    p = self.consume(&args);
                    p.push(("output".into(), json!(output)));
                    self.event(n, "output", json!({"from":args[0].temp}), p)?;
                    if !text.is_empty() && self.swap_before_output.is_none() {
                        let a: Vec<_> = self.ints.values().collect();
                        let swapped = a.len() == 2
                            && a[0].2
                            && a[1].2
                            && a[0].0 == a[1].1
                            && a[1].0 == a[0].1;
                        self.swap_before_output = Some(swapped);
                        if swapped {
                            self.hit(n, "swap-two-slots")
                        }
                    }
                    self.usage.output_bytes += text.len();
                    match args[0].origin.as_str() {
                        "return" => self.hit(n, "method-return"),
                        "concat-difference" => self.hit(n, "concat"),
                        _ => {}
                    }
                    return Ok(Value::default());
                }
                _ => return self.call(n, self.code.funcs[op], &args),
            },
            _ => unreachable!(),
        };
        let v = self.emit(
            n,
            event,
            Value {
                data,
                temp: 0,
                origin,
            },
            &args,
            p,
        )?;
        if event == "alloc" {
            self.usage.objects += 1
        }
        if !hit.is_empty() {
            self.hit(n, hit);
            if matches!(hit, "multiply" | "divide" | "mod") {
                self.hit(n, "int-op")
            }
        }
        Ok(v)
    }
}
impl Machine<'_> {
    fn goal(&self, require: &str) -> bool {
        if self.reads != self.input.lines().count() || self.state["inputOffset"] != self.input.len()
        {
            return false;
        }
        let has = |k: &str| self.hits.contains(k);
        let valid = self
            .input
            .lines()
            .last()
            .and_then(|x| x.parse::<i32>().ok())
            .unwrap_or_default()
            > 0;
        let protected = has("branch")
            && if valid {
                has("divide")
            } else {
                !has("divide") && !has("mod")
            };
        match require {
            "read" => true,
            "swap-two-slots" => {
                let a: Vec<_> = self.ints.values().collect();
                self.swap_before_output == Some(true)
                    && a.len() == 2
                    && a[0].2
                    && a[1].2
                    && a[0].0 == a[1].1
                    && a[1].0 == a[0].1
            }
            "guard" => protected,
            "distinct-write" => self.copy,
            "array-loop-guard" => {
                protected && has("alloc") && (!valid || has("loop") && has("read-index"))
            }
            _ => has(require),
        }
    }
}
pub fn run(
    code: &Checked,
    input: &str,
    usage: &mut Usage,
    test: Option<&J>,
    index: usize,
    require: &str,
    review: bool,
) -> (J, Option<String>) {
    let start = initial();
    let mut m = Machine {
        code,
        state: start.clone(),
        steps: String::new(),
        cps: format!("\"0\":{start}"),
        cursor: 0,
        live: 0,
        usage,
        input,
        frames: vec![],
        depth: 0,
        features: vec![],
        hits: BTreeSet::new(),
        reads: 0,
        ints: BTreeMap::new(),
        swap_before_output: None,
        loaded: BTreeMap::new(),
        original: None,
        copy: false,
        review,
    };
    let f = code.funcs["Main"];
    let result = m
        .call(f, f, &[])
        .and_then(|_| m.release(f))
        .and_then(|_| m.event(f, "end", J::Null, vec![]));
    let (status, diag) = match result {
        Ok(()) => ("completed", J::Null),
        Err(e) => diagnose(e, "run"),
    };
    let reason = if status == "limited" {
        "limited"
    } else if status == "error" {
        "program-error"
    } else if let Some(j) = test {
        if j["stdout"] != m.state["output"] {
            "wrong-output"
        } else if !m.goal(require) {
            "goal-unmet"
        } else {
            "passed"
        }
    } else {
        "passed"
    };
    let row = json!({"index":index,"status":status,"diagnostic":diag,"stdout":m.state["output"],"features":m.features,"reason":reason,"passed":reason=="passed"});
    let complete = if status == "completed" {
        "complete"
    } else {
        "prefix"
    };
    let bytes = m.size() - (8 - complete.len());
    m.usage.trace_bytes += bytes;
    let replay=m.review.then(||{
 let terminal=json!({"cursor":m.cursor,"status":status,"diagnostic":diag});
 let trace=format!(r#"{{"initialState":{start},"steps":[{}],"checkpoints":{{{}}},"completeness":"{complete}"}}"#,m.steps,m.cps);
 debug_assert_eq!(trace.len(),bytes);
 format!(r#"{{"terminal":{terminal},"features":{},"trace":{trace}}}"#,json!(m.features))
 });
    (row, replay)
}
