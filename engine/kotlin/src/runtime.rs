use super::*;
use trace::{Tape, Totals, cap};
pub struct Vm<'a> {
    pub a: &'a Tree,
    pub m: &'a mut budget::Meter,
    pub totals: &'a mut Totals,
    pub tape: Tape,
    pub input: &'a str,
    pub scopes: Vec<usize>,
    pub frames: Vec<(usize, usize)>,
    pub depth: usize,
}
fn int(v: &J) -> i32 {
    v.as_i64().unwrap() as i32
}
fn truth(v: &J) -> bool {
    v.as_bool() == Some(true)
}
fn object(v: &J) -> String {
    format!("o{}", num(&v["ref"]))
}
impl Vm<'_> {
    fn emit(&mut self, i: Id, event: Code, skipped: Vec<Id>) -> R<()> {
        self.tape
            .commit(self.m, self.totals, i, event, skipped)
            .map_err(|f| self.a.focus(i, f.0))
    }
    fn enter(&mut self, i: Id) -> R<()> {
        let id = self.tape.next();
        self.tape.set(
            &format!("s{id}"),
            json!({"frame":self.frames.last().unwrap().0,"node":i}),
        );
        self.scopes.push(id);
        self.emit(i, "scope-enter", vec![])
    }
    fn exit(&mut self, i: Id) -> R<()> {
        let id = self.scopes.pop().unwrap();
        let prefix = format!("b{id}.");
        let keys = self
            .tape
            .state
            .range(prefix.clone()..)
            .take_while(|(k, _)| k.starts_with(&prefix))
            .map(|(k, _)| k.clone())
            .collect::<Vec<_>>();
        for k in keys {
            self.tape.del(&k);
            self.tape.live -= 16
        }
        self.tape.del(&format!("s{id}"));
        self.tape.collect();
        self.emit(i, "scope-exit", vec![])
    }
    fn binding(&self, name: &str) -> String {
        for &s in self.scopes[self.frames.last().unwrap().1..].iter().rev() {
            let k = format!("b{s}.{name}");
            if self.tape.state.contains_key(&k) {
                return k;
            }
        }
        unreachable!()
    }
    fn declare(&mut self, i: Id, v: J) -> R<()> {
        let n = &self.a.nodes[i];
        let id = self.tape.next();
        let scope = self.scopes.last().unwrap();
        self.tape.set(&format!("b{scope}.{}",n.text),json!({"id":id,"name":n.text,"type":n.ty,"rebind":n.kind=="var","write":n.ty=="MutableList<Int>","value":v}));
        self.tape.live += 16;
        self.emit(i, "declare", vec![])
    }
    fn alloc(&mut self, i: Id, v: J, mutable: bool) -> R<J> {
        let bytes = 16
            + if let Some(s) = v.as_str() {
                fuel(self.m, s.len().div_ceil(64))?;
                s.len()
            } else {
                v.as_array().unwrap().len() * 4
            };
        cap(self.tape.live + bytes, trace::LIVE, "E_MEMORY_LIMIT")
            .map_err(|e| self.a.focus(i, e.0))?;
        let id = self.tape.next();
        self.tape.allocated += 1;
        self.tape.live += bytes;
        self.tape.set(
            &format!("o{id}"),
            json!({"id":id,"data":v,"mutable":mutable,"bytes":bytes}),
        );
        Ok(json!({"ref":id}))
    }
    fn show(&mut self, v: &J) -> R<String> {
        if v.is_object() {
            let s = self.tape.state[&object(v)]["data"].as_str().unwrap();
            fuel(self.m, s.len().div_ceil(64))?;
            Ok(s.to_owned())
        } else {
            Ok(v.to_string())
        }
    }
    fn call(&mut self, i: Id, fun: Id, args: &[J]) -> R<J> {
        if self.frames.len() >= 32 {
            return Err(self.a.focus(i, "E_STACK_LIMIT"));
        }
        let n = &self.a.nodes[fun];
        let id = self.tape.next();
        self.frames.push((id, self.scopes.len()));
        self.tape.set(
            &format!("f{id}"),
            json!({"name":n.text,"function":fun,"returnTo":i}),
        );
        self.emit(i, if i == fun { "start" } else { "call" }, vec![])?;
        let body = *n.kids.last().unwrap();
        self.enter(body)?;
        for (&j, v) in n.kids.iter().zip(args) {
            self.declare(j, v.clone())?
        }
        let mut out = J::Null;
        for &j in &self.a.nodes[body].kids {
            let x = &self.a.nodes[j];
            if x.kind == "return" {
                if let Some(&r) = x.kids.first() {
                    out = self.eval(r)?;
                    self.tape
                        .set(&format!("r{id}"), json!({"value":out,"node":j}));
                    self.tape.live += 16;
                }
                self.emit(j, "return", vec![])?;
                break;
            }
            self.eval(j)?;
        }
        self.exit(body)?;
        self.frames.pop();
        self.tape.del(&format!("f{id}"));
        if self.tape.state.contains_key(&format!("r{id}")) {
            self.tape.del(&format!("r{id}"));
            self.tape.live -= 16
        }
        Ok(out)
    }
    pub fn run(&mut self) -> R<()> {
        let main = self.a.fun["main"];
        self.call(main, main, &[])?;
        self.tape.set("status", json!("completed"));
        self.emit(main, "end", vec![])
    }
    pub(crate) fn eval(&mut self, i: Id) -> R<J> {
        self.depth += 1;
        if self.depth > 256 {
            return Err(self.a.focus(i, "E_DEPTH_LIMIT"));
        }
        fuel(self.m, 1)?;
        let n = &self.a.nodes[i];
        let k = &n.kids;
        let op = n.text.as_str();
        let a = k.first().copied().unwrap_or(0);
        let b = k.get(1).copied().unwrap_or(0);
        let output_before = self.tape.state["stdout"].as_str().unwrap().len();
        let mut event = "value";
        let mut skip = vec![];
        let mut args = vec![];
        let mut temps = vec![];
        // Each expression owns its operand slots until the atomic result replaces them.
        macro_rules! arg{($j:expr)=>{{let j=$j;let v=self.eval(j)?;
 let key=format!("t{}.{}",self.depth,temps.len());self.tape.set(&key,json!({"node":j,"value":v}));self.tape.live+=16;temps.push(key);v}}}
        let val = match n.kind {
            "int" => json!(op.parse::<i32>().unwrap()),
            "literal" => match op {
                "true" => json!(true),
                "false" => json!(false),
                _ => J::Null,
            },
            "name" => self.tape.state[&self.binding(op)]["value"].clone(),
            "group" => self.eval(a)?,
            "string" => {
                let mut s = String::new();
                for &j in k {
                    let part = &self.a.nodes[j];
                    if part.kind == "text" {
                        s.push_str(&part.text[1..])
                    } else {
                        event = "template";
                        let v = arg!(j);
                        let piece = self.show(&v)?;
                        cap(
                            self.tape.live + s.len() + piece.len() + 16,
                            trace::LIVE,
                            "E_MEMORY_LIMIT",
                        )
                        .map_err(|e| self.a.focus(i, e.0))?;
                        s += &piece
                    }
                }
                self.alloc(i, J::String(s), false)?
            }
            "prefix" => {
                let v = arg!(a);
                match op {
                    "!" => json!(!truth(&v)),
                    _ => {
                        event = "arithmetic";
                        json!(if op == "-" {
                            int(&v).wrapping_neg()
                        } else {
                            int(&v)
                        })
                    }
                }
            }
            "binary" => {
                let l = arg!(a);
                if matches!(op, "&&" | "||" | "?:") {
                    event = if op == "?:" { "elvis" } else { "short-circuit" };
                    let skip_right = match op {
                        "&&" => !truth(&l),
                        "||" => truth(&l),
                        _ => !l.is_null(),
                    };
                    self.emit(i, event, if skip_right { vec![b] } else { vec![] })?;
                    event = "value";
                    if skip_right { l } else { self.eval(b)? }
                } else {
                    let r = arg!(b);
                    match op {
                        "==" | "!=" => {
                            let eq = if l.is_object() && r.is_object() {
                                self.show(&l)? == self.show(&r)?
                            } else {
                                l == r
                            };
                            json!(eq == (op == "=="))
                        }
                        "in" => json!(
                            (r[0].as_i64().unwrap()..r[1].as_i64().unwrap())
                                .contains(&i64::from(int(&l)))
                        ),
                        ".." | "until" => {
                            json!([int(&l), i64::from(int(&r)) + i64::from(op == "..")])
                        }
                        _ => {
                            let (x, y) = (int(&l), int(&r));
                            match op {
                                "<" => json!(x < y),
                                ">" => json!(x > y),
                                "<=" => json!(x <= y),
                                ">=" => json!(x >= y),
                                _ => {
                                    event = "arithmetic";
                                    json!(match op {
                                        "+" => x.wrapping_add(y),
                                        "-" => x.wrapping_sub(y),
                                        "*" => x.wrapping_mul(y),
                                        _ if y == 0 => return Err(self.a.focus(i, "E_DIV_ZERO")),
                                        "/" => x.wrapping_div(y),
                                        _ => x.wrapping_rem(y),
                                    })
                                }
                            }
                        }
                    }
                }
            }
            "access" => {
                let v = arg!(a);
                if op == "?." {
                    self.emit(i, "safe-call", if v.is_null() { vec![b] } else { vec![] })?
                }
                if v.is_null() {
                    J::Null
                } else {
                    match self.a.nodes[b].text.as_str() {
                        "length" => json!(self.show(&v)?.encode_utf16().count()),
                        "size" => json!(
                            self.tape.state[&object(&v)]["data"]
                                .as_array()
                                .unwrap()
                                .len()
                        ),
                        _ => {
                            event = "parse";
                            json!(self.show(&v)?.parse::<i32>().ok())
                        }
                    }
                }
            }
            "index" => {
                let v = arg!(a);
                let j = int(&arg!(b)) as usize;
                event = "list-read";
                self.tape.state[&object(&v)]["data"]
                    .get(j)
                    .cloned()
                    .ok_or_else(|| self.a.fault(i, "E_BOUNDS"))?
            }
            "assign" => {
                let left = &self.a.nodes[a];
                if left.kind == "index" {
                    let list = arg!(left.kids[0]);
                    let j = int(&arg!(left.kids[1])) as usize;
                    let x = arg!(b);
                    let key = object(&list);
                    let mut o = self.tape.state[&key].clone();
                    if o["data"].get(j).is_none() {
                        return Err(self.a.fault(a, "E_BOUNDS"));
                    }
                    o["data"][j] = x;
                    self.tape.set(&key, o);
                    event = "list-write"
                } else {
                    let x = arg!(b);
                    let key = self.binding(&left.text);
                    let mut binding = self.tape.state[&key].clone();
                    binding["value"] = x;
                    self.tape.set(&key, binding);
                    event = "assign"
                }
                J::Null
            }
            "val" | "var" => {
                let v = self.eval(a)?;
                self.declare(i, v)?;
                self.depth -= 1;
                return Ok(J::Null);
            }
            "block" => {
                self.enter(i)?;
                let mut v = J::Null;
                for &j in k {
                    v = self.eval(j)?
                }
                if n.ty != "Unit" {
                    let key = format!("t{}.block", self.depth);
                    self.tape.set(&key, json!({"node":i,"value":v}));
                    self.tape.live += 16;
                    temps.push(key)
                }
                self.exit(i)?;
                event = "block-end";
                if n.ty == "Unit" { J::Null } else { v }
            }
            "if" | "when" => {
                let mut v = J::Null;
                for (pos, pair) in k.chunks(2).enumerate() {
                    let chosen = pair.len() == 1 || truth(&arg!(pair[0]));
                    let j = *pair.last().unwrap();
                    let unused = if chosen {
                        k[(pos * 2 + pair.len())..].to_vec()
                    } else {
                        vec![j]
                    };
                    self.emit(i, "branch", unused)?;
                    if chosen {
                        v = self.eval(j)?;
                        break;
                    }
                }
                if n.ty == "Unit" { J::Null } else { v }
            }
            "while" | "for" => {
                let is_for = n.kind == "for";
                let (mut x, end) = if is_for {
                    let v = arg!(a);
                    (v[0].as_i64().unwrap(), v[1].as_i64().unwrap())
                } else {
                    (0, 0)
                };
                let key = format!("l{}.{}", self.frames.last().unwrap().0, i);
                loop {
                    fuel(self.m, 1)?;
                    let take = if is_for {
                        x < end
                    } else {
                        truth(&self.eval(a)?)
                    };
                    if !take {
                        self.tape.del(&key);
                        skip.push(b);
                        break;
                    }
                    self.tape.set(&key, json!([x, end]));
                    self.emit(i, "iteration", vec![])?;
                    if is_for {
                        self.enter(i)?;
                        self.declare(i, json!(x))?
                    }
                    self.eval(b)?;
                    if is_for {
                        self.exit(i)?
                    }
                    x += 1;
                }
                event = "loop";
                J::Null
            }
            "call" => {
                for &j in k {
                    args.push(arg!(j))
                }
                match op {
                    "readlnOrNull" => {
                        event = "input";
                        let cur = num(&self.tape.state["inputCursor"]);
                        let tail = &self.input[cur..];
                        if tail.is_empty() {
                            J::Null
                        } else {
                            let (s, len) = if let Some((line, _)) = tail.split_once('\n') {
                                (line.strip_suffix('\r').unwrap_or(line), line.len() + 1)
                            } else {
                                (tail, tail.len())
                            };
                            self.tape.set("inputCursor", json!(cur + len));
                            self.alloc(i, json!(s), false)?
                        }
                    }
                    "print" | "println" => {
                        event = "output";
                        let mut s = self.show(&args[0])?;
                        if op == "println" {
                            s.push('\n')
                        }
                        cap(self.totals.output + s.len(), 16384, "E_OUTPUT_LIMIT")
                            .map_err(|e| self.a.focus(i, e.0))?;
                        let prev = self.tape.state["stdout"].as_str().unwrap();
                        self.tape.set("stdout", json!(format!("{prev}{s}")));
                        J::Null
                    }
                    "listOf" | "mutableListOf" => {
                        event = "list-create";
                        self.alloc(i, J::Array(args), op == "mutableListOf")?
                    }
                    _ => {
                        event = "resume";
                        self.call(i, self.a.fun[op], &args)?
                    }
                }
            }
            _ => unreachable!(),
        };
        for t in temps {
            self.tape.del(&t);
            self.tape.live -= 16
        }
        let key = format!("t{}.result", self.depth);
        if n.ty != "Unit" && n.kind != "for" {
            self.tape.set(&key, json!({"node":i,"value":val}));
            self.tape.live += 16
        }
        if self
            .tape
            .state
            .range("o".to_string().."p".to_string())
            .next()
            .is_some()
        {
            self.tape.collect();
        }
        self.emit(i, event, skip)?;
        if event == "output" {
            self.totals.output += self.tape.state["stdout"].as_str().unwrap().len() - output_before
        }
        if self.tape.state.contains_key(&key) {
            self.tape.del(&key);
            self.tape.live -= 16
        }
        self.depth -= 1;
        Ok(val)
    }
}
