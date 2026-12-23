use super::*;
type Env = Vec<BTreeMap<String, Id>>;
fn base(t: &str) -> &str {
    t.trim_end_matches('?')
}
fn fit(l: &str, r: &str) -> bool {
    l == r
        || l == "List<Int>" && r == "MutableList<Int>"
        || l.ends_with('?') && (r == base(l) || r == "null")
}
fn scalar(t: &str) -> bool {
    matches!(base(t), "Int" | "String" | "Boolean" | "null")
}
fn merge(a: &str, b: &str) -> Option<String> {
    if a == b || fit(a, b) {
        Some(a.to_string())
    } else if fit(b, a) {
        Some(b.to_string())
    } else if a == "null" && scalar(b) {
        Some(format!("{b}?"))
    } else if b == "null" && scalar(a) {
        Some(format!("{a}?"))
    } else {
        None
    }
}
fn find(e: &Env, k: &str) -> Option<Id> {
    e.iter().rev().find_map(|s| s.get(k).copied())
}
type Facts = BTreeSet<Id>;
impl Tree {
    fn assume(&self, e: &Env, mut f: Facts, i: Id, yes: bool) -> Facts {
        let n = &self.nodes[i];
        let k = &n.kids;
        if n.kind == "group" {
            return self.assume(e, f, k[0], yes);
        }
        if n.kind == "prefix" && n.text == "!" {
            return self.assume(e, f, k[0], !yes);
        }
        if n.kind == "binary" {
            if n.text == if yes { "&&" } else { "||" } {
                let f = self.assume(e, f, k[0], yes);
                return self.assume(e, f, k[1], yes);
            }
            if n.text == if yes { "!=" } else { "==" } {
                for (a, b) in [(k[0], k[1]), (k[1], k[0])] {
                    let a = &self.nodes[a];
                    if a.kind == "name"
                        && self.nodes[b].text == "null"
                        && let Some(v) = find(e, &a.text)
                        && self.nodes[v].kind != "var"
                    {
                        f.insert(v);
                    }
                }
            }
        }
        f
    }
    fn expect_type(&self, i: Id, t: &str) -> R<()> {
        if fit(t, &self.nodes[i].ty) {
            Ok(())
        } else {
            Err(self.fault(i, "E_TYPE"))
        }
    }
    fn bind(&self, e: &mut Env, i: Id) -> R<()> {
        if e.last_mut()
            .unwrap()
            .insert(self.nodes[i].text.clone(), i)
            .is_some()
        {
            return Err(self.focus(i, "E_NAME"));
        }
        Ok(())
    }
    pub fn check(&mut self, m: &mut budget::Meter) -> R<()> {
        fuel(m, self.nodes.len())?;
        for &i in &self.fun.values().copied().collect::<Vec<_>>() {
            let fun = self.nodes[i].clone();
            let (body, params) = fun.kids.split_last().unwrap();
            let mut env = vec![BTreeMap::new()];
            for &arg in params {
                self.bind(&mut env, arg)?
            }
            let stmts = self.nodes[*body].kids.clone();
            if fun.ty != "Unit"
                && !stmts
                    .last()
                    .is_some_and(|&j| self.nodes[j].kind == "return")
            {
                return Err(self.focus(i, "E_RETURN"));
            }
            for (ix, &j) in stmts.iter().enumerate() {
                if self.nodes[j].kind == "return" {
                    if ix + 1 != stmts.len() {
                        return Err(self.focus(j, "E_RETURN"));
                    }
                    if let Some(&r) = self.nodes[j].kids.first() {
                        let t = self.infer(&mut env, &Facts::new(), r, true)?;
                        if !fit(&fun.ty, &t) {
                            return Err(self.fault(r, "E_RETURN"));
                        }
                    } else if fun.ty != "Unit" {
                        return Err(self.focus(j, "E_RETURN"));
                    }
                } else {
                    self.infer(&mut env, &Facts::new(), j, false)?;
                }
            }
        }
        Ok(())
    }
    fn infer(&mut self, e: &mut Env, f: &Facts, i: Id, value: bool) -> R<String> {
        let n = self.nodes[i].clone();
        let op = n.text.as_str();
        let k = &n.kids;
        let a = k.first().copied().unwrap_or(0);
        let b = k.get(1).copied().unwrap_or(0);
        let out: String = match n.kind {
            "int" => "Int".into(),
            "literal" => if op == "null" { "null" } else { "Boolean" }.into(),
            "string" => {
                for &j in k {
                    if self.nodes[j].kind != "text" && !scalar(&self.infer(e, f, j, true)?) {
                        return Err(self.fault(j, "E_TYPE"));
                    }
                }
                "String".into()
            }
            "name" => {
                let v = find(e, op).ok_or_else(|| self.focus(i, "E_NAME"))?;
                let t = &self.nodes[v].ty;
                if f.contains(&v) {
                    base(t).into()
                } else {
                    t.clone()
                }
            }
            "group" => self.infer(e, f, a, value)?,
            "val" | "var" => {
                let t = self.infer(e, f, a, true)?;
                let ty = if n.ty.is_empty() { t.clone() } else { n.ty };
                if matches!(&*ty, "null" | "Unit" | "range") || !fit(&ty, &t) {
                    return Err(self.fault(a, "E_TYPE"));
                }
                self.bind(e, i)?;
                ty
            }
            "assign" => {
                let t = self.infer(e, f, a, true)?;
                match self.nodes[a].kind {
                    "name" => {
                        let v = find(e, &self.nodes[a].text).unwrap();
                        if self.nodes[v].kind != "var" {
                            return Err(self.focus(a, "E_IMMUTABLE"));
                        }
                    }
                    "index" => {
                        if self.nodes[self.nodes[a].kids[0]].ty != "MutableList<Int>" {
                            return Err(self.fault(a, "E_READ_ONLY"));
                        }
                    }
                    _ => return Err(self.fault(a, "E_SYNTAX")),
                }
                self.infer(e, f, b, true)?;
                self.expect_type(b, &t)?;
                "Unit".into()
            }
            "access" => {
                let t = self.infer(e, f, a, true)?;
                if t.ends_with('?') && op == "." {
                    return Err(self.focus(i, "E_NULLABLE"));
                }
                match &*self.nodes[b].text {
                    "size" if t.contains("List") && op == "." => "Int",
                    "length" if base(&t) == "String" => {
                        if op == "?." {
                            "Int?"
                        } else {
                            "Int"
                        }
                    }
                    "toIntOrNull" if base(&t) == "String" => "Int?",
                    _ => return Err(self.focus(b, "E_TYPE")),
                }
                .into()
            }
            "index" => {
                if !self.infer(e, f, a, true)?.contains("List") {
                    return Err(self.fault(a, "E_TYPE"));
                }
                self.infer(e, f, b, true)?;
                self.expect_type(b, "Int")?;
                "Int".into()
            }
            "prefix" => {
                let t = if op == "!" { "Boolean" } else { "Int" };
                self.infer(e, f, a, true)?;
                self.expect_type(a, t)?;
                t.into()
            }
            "binary" => {
                let l = self.infer(e, f, a, true)?;
                let facts = if matches!(op, "&&" | "||") {
                    self.assume(e, f.clone(), a, op == "&&")
                } else {
                    f.clone()
                };
                let r = self.infer(e, &facts, b, true)?;
                match op {
                    "?:" => {
                        if !scalar(&l) || !scalar(&r) {
                            return Err(self.fault(i, "E_TYPE"));
                        }
                        if l == "null" {
                            r
                        } else {
                            merge(base(&l), &r).ok_or_else(|| self.fault(i, "E_TYPE"))?
                        }
                    }
                    "==" | "!=" => {
                        if !scalar(&l) || !scalar(&r) || merge(&l, &r).is_none() {
                            return Err(self.fault(i, "E_TYPE"));
                        }
                        "Boolean".into()
                    }
                    "&&" | "||" => {
                        self.expect_type(a, "Boolean")?;
                        self.expect_type(b, "Boolean")?;
                        "Boolean".into()
                    }
                    _ => {
                        self.expect_type(a, "Int")?;
                        self.expect_type(b, if op == "in" { "range" } else { "Int" })?;
                        match op {
                            "in" | "<" | "<=" | ">" | ">=" => "Boolean",
                            ".." | "until" => "range",
                            _ => "Int",
                        }
                        .into()
                    }
                }
            }
            "if" | "when" => {
                if n.kind == "if" && value && k.len() == 2 {
                    return Err(self.focus(i, "E_BRANCH"));
                }
                let mut facts = f.clone();
                let mut ty = None::<String>;
                for pair in k.chunks(2) {
                    let mut arm = facts.clone();
                    if pair.len() == 2 {
                        let cond = pair[0];
                        self.infer(e, &facts, cond, true)?;
                        self.expect_type(cond, "Boolean")?;
                        arm = self.assume(e, arm, cond, true);
                        facts = self.assume(e, facts, cond, false)
                    }
                    let j = *pair.last().unwrap();
                    let t = self.infer(e, &arm, j, value)?;
                    if value {
                        ty = Some(if let Some(ref old) = ty {
                            merge(old, &t).ok_or_else(|| self.fault(j, "E_TYPE"))?
                        } else {
                            t
                        })
                    }
                }
                ty.unwrap_or("Unit".into())
            }
            "block" => {
                e.push(BTreeMap::new());
                let mut t = "Unit".to_string();
                for &j in k {
                    let last = value && Some(&j) == k.last();
                    if last && matches!(self.nodes[j].kind, "val" | "var" | "assign") {
                        return Err(self.fault(j, "E_BRANCH"));
                    }
                    t = self.infer(e, f, j, last)?
                }
                e.pop();
                if value { t } else { "Unit".into() }
            }
            "for" | "while" => {
                self.infer(e, f, a, true)?;
                self.expect_type(a, if n.kind == "for" { "range" } else { "Boolean" })?;
                e.push(BTreeMap::new());
                if n.kind == "for" {
                    self.nodes[i].ty = "Int".into();
                    self.bind(e, i)?
                }
                let arm = self.assume(e, f.clone(), a, true);
                self.infer(e, &arm, b, false)?;
                e.pop();
                "Unit".into()
            }
            "call" => {
                let arity = || self.focus(i, "E_ARITY");
                let sig = match op {
                    "readlnOrNull" => (vec![], "String?".into()),
                    "print" | "println" => (vec!["scalar".into()], "Unit".into()),
                    "listOf" | "mutableListOf" => {
                        if k.is_empty() {
                            return Err(arity());
                        }
                        if k.len() > 256 {
                            return Err(self.focus(i, "E_LIST_LIMIT"));
                        }
                        (
                            vec!["Int".into(); k.len()],
                            if op == "listOf" {
                                "List<Int>"
                            } else {
                                "MutableList<Int>"
                            }
                            .into(),
                        )
                    }
                    _ => {
                        let fun = &self.nodes
                            [*self.fun.get(op).ok_or_else(|| self.focus(i, "E_NAME"))?];
                        (
                            fun.kids
                                .iter()
                                .take(fun.kids.len() - 1)
                                .map(|&j| self.nodes[j].ty.clone())
                                .collect::<Vec<String>>(),
                            fun.ty.clone(),
                        )
                    }
                };
                if k.len() != sig.0.len() {
                    return Err(arity());
                }
                for (&j, t) in k.iter().zip(sig.0) {
                    let got = self.infer(e, f, j, true)?;
                    if !(if t == "scalar" {
                        scalar(&got)
                    } else {
                        fit(&t, &got)
                    }) {
                        return Err(self.fault(j, "E_TYPE"));
                    }
                }
                sig.1
            }
            _ => return Err(self.focus(i, "E_RETURN")),
        };
        if value && out == "Unit" {
            return Err(self.fault(i, "E_TYPE"));
        }
        if n.kind != "for" {
            self.nodes[i].ty = out.clone()
        }
        Ok(out)
    }
}
