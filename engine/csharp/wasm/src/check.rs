use super::*;
use std::collections::{BTreeMap, HashSet};
type Env = BTreeMap<String, (String, bool)>;
fn fits(t: &str, s: &str) -> bool {
    t == s || s == "null" && matches!(t, "int[]" | "string")
}
pub fn math(op: &str, x: i32, y: i32, checked: bool) -> Result<i32, Code> {
    let (z, ov) = match op {
        "+" => x.overflowing_add(y),
        "-" => x.overflowing_sub(y),
        "*" => x.overflowing_mul(y),
        "/" | "%" if y == 0 => return Err("E_ZERO"),
        "/" => return x.checked_div(y).ok_or("E_OVERFLOW"),
        "%" => return x.checked_rem(y).ok_or("E_OVERFLOW"),
        _ => unreachable!(),
    };
    if checked && ov {
        Err("E_OVERFLOW")
    } else {
        Ok(z)
    }
}
pub struct Checked<'a> {
    pub funcs: BTreeMap<&'a str, &'a Node>,
    pub types: Vec<String>,
    edges: BTreeMap<String, Vec<(String, usize, usize)>>,
    top: bool,
    current: String,
}
impl Checked<'_> {
    fn expr(&mut self, n: &Node, env: &Env, mode: Option<bool>) -> R<(String, Option<i32>)> {
        let op = n.v.as_str();
        let mode = if n.k == "group" && !op.is_empty() {
            Some(op == "checked")
        } else {
            mode
        };
        let mut args = vec![];
        for c in &n.kids {
            args.push(self.expr(c, env, mode)?)
        }
        let t = |i: usize| args[i].0.as_str();
        let mut num = None;
        let ty = match n.k {
            "literal" => {
                if n.t == "int" {
                    num = op.parse().ok()
                }
                n.t.as_str()
            }
            "name" => {
                let (ty, set) = env.get(op).ok_or(n.err("E_NAME"))?;
                n.check(*set, "E_ASSIGN")?;
                ty
            }
            "group" => {
                num = args[0].1;
                t(0)
            }
            "call" => match op {
                "Console.ReadLine" => {
                    n.check(args.is_empty(), "E_CALL")?;
                    "string"
                }
                "Console.WriteLine" | "Console.Write" => {
                    n.check(args.len() == 1, "E_CALL")?;
                    n.check(matches!(t(0), "string" | "bool" | "int"), "E_TYPE")?;
                    "void"
                }
                "int.Parse" => {
                    n.check(args.len() == 1, "E_CALL")?;
                    n.check(fits("string", t(0)), "E_TYPE")?;
                    "int"
                }
                _ => {
                    n.check(!env.contains_key(op), "E_CALL")?;
                    let f = self.funcs.get(op).ok_or(n.err("E_CALL"))?;
                    n.check(f.kids.len() == args.len() + 1, "E_CALL")?;
                    for (i, k) in n.kids.iter().enumerate() {
                        k.check(fits(&f.kids[i].t, t(i)), "E_TYPE")?
                    }
                    self.edges
                        .entry(self.current.clone())
                        .or_default()
                        .push((op.into(), n.a, n.b));
                    &f.t
                }
            },
            "new" => {
                n.check(t(0) == "int", "E_TYPE")?;
                n.check(args[0].1.is_none_or(|i| i >= 0), "E_SIZE_CONST")?;
                "int[]"
            }
            "array" => {
                n.check(args.iter().all(|v| v.0 == "int"), "E_TYPE")?;
                "int[]"
            }
            "index" | "length" => {
                n.check(
                    t(0) == "int[]" && (n.k == "length" || t(1) == "int"),
                    "E_TYPE",
                )?;
                "int"
            }
            "conditional" => {
                n.check(
                    t(0) == "bool" && t(1) == t(2) && !matches!(t(1), "void" | "null"),
                    "E_TYPE",
                )?;
                t(1)
            }
            "unary" if op == "!" => {
                n.check(t(0) == "bool", "E_TYPE")?;
                "bool"
            }
            "binary" if matches!(op, "&&" | "||") => {
                n.check(t(0) == "bool" && t(1) == "bool", "E_TYPE")?;
                "bool"
            }
            "binary" if matches!(op, "==" | "!=") => {
                n.check(
                    t(0) != "void" && (fits(t(0), t(1)) || fits(t(1), t(0))),
                    "E_TYPE",
                )?;
                "bool"
            }
            "binary" if op == "+" && (t(0) == "string" || t(1) == "string") => {
                n.check(
                    args.iter()
                        .all(|a| !matches!(a.0.as_str(), "void" | "int[]")),
                    "E_TYPE",
                )?;
                "string"
            }
            _ => {
                n.check(args.iter().all(|a| a.0 == "int"), "E_TYPE")?;
                if matches!(op, "<" | ">" | "<=" | ">=") {
                    "bool"
                } else {
                    let (x, y) = if n.k == "unary" {
                        (Some(0), args[0].1)
                    } else {
                        (args[0].1, args[1].1)
                    };
                    if matches!(op, "/" | "%") && y == Some(0) {
                        return Err(n.err("E_CONST_ZERO"));
                    }
                    if let (Some(x), Some(y)) = (x, y) {
                        num = Some(
                            math(op, x, y, mode.unwrap_or(true))
                                .map_err(|_| n.err("E_CONST_OVER"))?,
                        )
                    }
                    "int"
                }
            }
        }
        .to_string();
        self.types[n.id] = ty.clone();
        Ok((ty, num))
    }
    fn statement(&mut self, n: &Node, env: &mut Env, loops: usize) -> R<bool> {
        let kids = &n.kids;
        let first = || &kids[0];
        match n.k {
            "block" => {
                let mut scope = env.clone();
                let mut next = true;
                for s in kids {
                    next &= self.statement(s, &mut scope, loops)?
                }
                for (k, v) in env.iter_mut() {
                    v.1 = scope[k].1
                }
                return Ok(next);
            }
            "declare" => {
                n.check(!env.contains_key(&n.v), "E_DUPLICATE")?;
                n.check(n.t != "void", "E_TYPE")?;
                let var = n.t == "var";
                let mut ty = n.t.clone();
                if let Some(c) = kids.first() {
                    let (t, _) = self.expr(c, env, None)?;
                    if var {
                        n.check(
                            !matches!(t.as_str(), "null" | "void") && c.k != "array",
                            "E_INFER",
                        )?;
                        ty = t
                    } else {
                        n.check(fits(&ty, &t), "E_TYPE")?
                    }
                } else {
                    n.check(!var, "E_INFER")?
                }
                self.types[n.id] = ty.clone();
                env.insert(n.v.clone(), (ty, !kids.is_empty()));
            }
            "assign" => {
                let lhs = first();
                let t = match lhs.k {
                    "length" => return Err(lhs.err("E_READONLY")),
                    "name" => env.get(&lhs.v).ok_or(lhs.err("E_NAME"))?.0.clone(),
                    "index" => self.expr(lhs, env, None)?.0,
                    _ => return Err(lhs.err("E_TYPE")),
                };
                let rhs = self.expr(&kids[1], env, None)?.0;
                n.check(fits(&t, &rhs), "E_TYPE")?;
                if lhs.k == "name" {
                    env.get_mut(&lhs.v).unwrap().1 = true
                }
            }
            "invoke" => {
                self.expr(first(), env, None)?;
            }
            "jump" => {
                if n.v == "return" {
                    n.check(!self.top, "E_FLOW")?;
                    let t = if kids.is_empty() {
                        "void".into()
                    } else {
                        self.expr(first(), env, None)?.0
                    };
                    n.check(
                        fits(&self.funcs[self.current.as_str()].t, &t)
                            && (kids.is_empty() || t != "void"),
                        "E_TYPE",
                    )?
                } else {
                    n.check(loops > 0, "E_FLOW")?
                }
                return Ok(false);
            }
            "if" => {
                first().check(self.expr(first(), env, None)?.0 == "bool", "E_TYPE")?;
                let mut yes = env.clone();
                let mut no = env.clone();
                let y = self.statement(&kids[1], &mut yes, loops)?;
                let z = if kids.len() > 2 {
                    self.statement(&kids[2], &mut no, loops)?
                } else {
                    true
                };
                let take_y = y && !(first().k == "literal" && first().v == "false");
                let take_z = z && !(first().k == "literal" && first().v == "true");
                for (k, v) in env.iter_mut() {
                    v.1 = (!take_y || yes[k].1) && (!take_z || no[k].1)
                }
                return Ok(take_y || take_z);
            }
            "for" | "while" => {
                let mut scope = env.clone();
                let offset = usize::from(n.k == "for");
                if offset == 1 {
                    self.statement(first(), &mut scope, loops)?;
                }
                let test = &kids[offset];
                test.check(self.expr(test, &scope, None)?.0 == "bool", "E_TYPE")?;
                if offset == 1 {
                    self.statement(&kids[2], &mut scope.clone(), loops)?;
                }
                self.statement(kids.last().unwrap(), &mut scope, loops + 1)?;
            }
            _ => unreachable!(),
        }
        Ok(true)
    }
    fn visit(&self, key: &str, active: &mut HashSet<String>, done: &mut HashSet<String>) -> R<()> {
        if done.contains(key) {
            return Ok(());
        }
        active.insert(key.into());
        if let Some(edges) = self.edges.get(key) {
            for (name, a, b) in edges {
                if active.contains(name) {
                    return Err(("E_RECURSION", *a, *b));
                }
                self.visit(name, active, done)?
            }
        }
        active.remove(key);
        done.insert(key.into());
        Ok(())
    }
}
pub fn check(p: &Program) -> R<Checked<'_>> {
    let mut table = Checked {
        funcs: p.funcs.iter().map(|n| (n.v.as_str(), n)).collect(),
        types: vec![String::new(); p.nodes.len() + 1],
        edges: BTreeMap::new(),
        top: p.entry == "top",
        current: String::new(),
    };
    for f in &p.funcs {
        table.current = f.v.clone();
        f.check(f.t != "var", "E_TYPE")?;
        let mut env = Env::new();
        let (body, params) = f.kids.split_last().unwrap();
        for a in params {
            a.check(!matches!(a.t.as_str(), "var" | "void"), "E_TYPE")?;
            a.check(
                env.insert(a.v.clone(), (a.t.clone(), true)).is_none(),
                "E_DUPLICATE",
            )?
        }
        let next = table.statement(body, &mut env, 0)?;
        f.check(!next || f.t == "void", "E_RETURN")?
    }
    let mut done = HashSet::new();
    for f in &p.funcs {
        table.visit(&f.v, &mut HashSet::new(), &mut done)?
    }
    Ok(table)
}
