use super::*;
pub fn cast(x: V, t: T, constant: bool, p: P) -> R<V> {
    if let N(n) = x {
        if constant {
            bound(n.bits() as usize, 256, "E_CONST_LIMIT", p)?;
            if t == Byte && n.to_u8().is_none() || matches!(t, Int | Rune) && n.to_i32().is_none() {
                return fail("E_CONST_RANGE", p);
            }
            return Ok(N(n));
        }
        let n = n.to_i64().unwrap();
        return Ok(if t == Byte {
            number(n as u8)
        } else {
            number(n as i32)
        });
    }
    Ok(x)
}
pub fn op(o: &Node, x: V, y: V, t: T, constant: bool) -> R<V> {
    let z = match o.s.as_str() {
        "==" => B(x == y),
        "!=" => B(x != y),
        "<" => B(x < y),
        ">" => B(x > y),
        "<=" => B(x <= y),
        ">=" => B(x >= y),
        "&&" => B(x == B(true) && y == B(true)),
        "||" => B(x == B(true) || y == B(true)),
        "!" => B(y == B(false)),
        "+" if t == Str => {
            let (S(a), S(b)) = (x, y) else { unreachable!() };
            bound(a.len() + b.len(), 1048568, "E_MEMORY_LIMIT", o.p)?;
            S(Rc::new([a.as_slice(), b.as_slice()].concat()))
        }
        "+" => N(x.num() + y.num()),
        "-" => N(x.num() - y.num()),
        "*" => N(x.num() * y.num()),
        "/" | "%" if y.num().is_zero() => return fail("E_DIV_ZERO", o.at),
        "/" => N(x.num() / y.num()),
        "%" => N(x.num() % y.num()),
        _ => return fail("E_TYPE", o.at),
    };
    cast(z, t, constant, o.p)
}
struct Check<'a> {
    g: &'a mut Tree,
    scopes: Vec<Map<String, I>>,
    unused: Set<(P, I)>,
    ret: Vec<T>,
    fmt: bool,
    m: &'a mut Meter,
    strings: usize,
}
impl Check<'_> {
    fn find(&self, s: &str) -> Option<I> {
        self.scopes.iter().rev().find_map(|l| l.get(s).copied())
    }
    fn declare(&mut self, i: I, t: T, c: Option<V>) -> R<()> {
        let a = &mut self.g.a[i];
        a.t = t;
        a.c = c;
        if a.s == "_" {
            return Ok(());
        }
        if self
            .scopes
            .last_mut()
            .unwrap()
            .insert(a.s.clone(), i)
            .is_some()
        {
            return fail("E_DUPLICATE", a.at);
        }
        if a.tag != "param" && a.c.is_none() {
            self.unused.insert((a.at, i));
        }
        Ok(())
    }
    fn required(&self, i: I, t: T, to: T) -> R<()> {
        let n = &self.g[i];
        if t == to {
            return Ok(());
        }
        if matches!(t, Num | Char) && to.numeric() {
            cast(n.c.clone().unwrap(), to, true, n.p)?;
            Ok(())
        } else {
            fail("E_TYPE", n.p)
        }
    }
    fn one(&mut self, i: I) -> R<T> {
        let t = self.expr(i)?;
        if matches!(t, Void | Pair) {
            return fail("E_ARITY", self.g[i].p);
        }
        Ok(t)
    }
    fn series(&mut self, k: &[I]) -> R<Vec<(I, T)>> {
        let mut res = vec![];
        for &i in k {
            let t = self.expr(i)?;
            if t == Pair && k.len() == 1 {
                let mut j = i;
                while self.g[j].tag == "paren" {
                    j = self.g[j].k[0]
                }
                for r in &self.g.funcs[&self.g[j].s].ret {
                    res.push((i, *r))
                }
            } else if matches!(t, Pair | Void) {
                return fail("E_ARITY", self.g[i].p);
            } else {
                res.push((i, t))
            }
        }
        Ok(res)
    }
    fn expr(&mut self, i: I) -> R<T> {
        let o = self.g[i].clone();
        let k = &o.k;
        let s = o.s.as_str();
        let mut c = None;
        self.m.cost(1, o.p)?;
        let t = match o.tag {
            "name" => {
                if let Some(j) = self.find(s) {
                    let d = &self.g[j];
                    self.unused.remove(&(d.at, j));
                    c = d.c.clone();
                    d.t
                } else if matches!(s, "true" | "false") {
                    c = Some(B(s == "true"));
                    Bool
                } else {
                    return fail("E_NAME", o.at);
                }
            }
            "literal" => return Ok(o.t),
            "paren" => {
                let t = self.expr(k[0])?;
                c = self.g[k[0]].c.clone();
                t
            }
            "array" => {
                let Arr(n) = o.t else { unreachable!() };
                for (j, &a) in k.iter().enumerate() {
                    if j >= n {
                        return fail("E_INDEX_CONST", self.g[a].p);
                    }
                    let t = self.one(a)?;
                    self.required(a, t, Int)?
                }
                o.t
            }
            "unary" => {
                let j = k[0];
                if s == "&" {
                    return fail("E_UNSUPPORTED", o.at);
                }
                let t = self.one(j)?;
                if !(s == "!" && t == Bool || s != "!" && t.numeric()) {
                    return fail("E_TYPE", o.at);
                }
                if let Some(v) = self.g[j].c.clone() {
                    c = Some(op(&o, number(0), v, t, true)?)
                }
                t
            }
            "binary" => {
                let (a, b) = (k[0], k[1]);
                let (l, r) = (self.one(a)?, self.one(b)?);
                let t = if l == r {
                    l
                } else if l.numeric() && r.numeric() && (l != l.typed() || r != r.typed()) {
                    let z = if l == l.typed() {
                        l
                    } else if r == r.typed() {
                        r
                    } else {
                        Char
                    };
                    self.required(a, l, z)?;
                    self.required(b, r, z)?;
                    z
                } else {
                    return fail("E_TYPE", o.at);
                };
                let res = match s {
                    "&&" | "||" if t == Bool => Bool,
                    "==" | "!=" if !matches!(t, Slice | Arr(_)) => Bool,
                    "<" | ">" | "<=" | ">=" if t.numeric() || t == Str => Bool,
                    "+" if t == Str => Str,
                    "+" | "-" | "*" | "/" | "%" if t.numeric() => t,
                    _ => return fail("E_TYPE", o.at),
                };
                if matches!(s, "/" | "%") && self.g[b].c == Some(number(0)) {
                    return fail("E_DIV_CONST", self.g[b].p);
                }
                if let (Some(x), Some(y)) = (self.g[a].c.clone(), self.g[b].c.clone()) {
                    if let (S(u), S(v)) = (&x, &y) {
                        self.strings += u.len() + v.len();
                        bound(self.strings, 1048576, "E_MEMORY_LIMIT", o.p)?
                    }
                    c = Some(op(&o, x, y, t, true)?)
                }
                res
            }
            "slice" | "index" => {
                let t = self.one(k[0])?;
                let slice = o.tag == "slice";
                let len = match t {
                    Str => {
                        if let Some(S(b)) = &self.g[k[0]].c {
                            Some(b.len())
                        } else {
                            None
                        }
                    }
                    Arr(n) => Some(n),
                    Slice => None,
                    _ => return fail("E_TYPE", o.p),
                };
                if slice && t != Str && self.g[k[0]].tag != "name" {
                    return fail("E_UNSUPPORTED", o.at);
                }
                let mut known = vec![];
                for &x in &k[1..] {
                    if x == 0 {
                        known.push(None);
                        continue;
                    }
                    if !self.one(x)?.numeric() {
                        return fail("E_TYPE", self.g[x].p);
                    }
                    let idx = self.g[x].c.as_ref().map(V::index);
                    if idx.is_some_and(|n| {
                        n > i32::MAX as usize || len.is_some_and(|l| n > l || !slice && n == l)
                    }) {
                        return fail("E_INDEX_CONST", self.g[x].p);
                    }
                    known.push(idx)
                }
                if slice && matches!((known[0],known[1]),(Some(a),Some(b)) if a>b) {
                    return fail("E_INDEX_CONST", (self.g[k[1]].p.0, self.g[k[2]].p.1));
                }
                if t == Str {
                    if slice { Str } else { Byte }
                } else if slice {
                    Slice
                } else {
                    Int
                }
            }
            "call" => {
                let arg = || k.first().copied().ok_or(Fault("E_ARITY", o.p));
                if self.find(s).is_some() {
                    return fail("E_TYPE", o.at);
                }
                if let Some(f) = self.g.funcs.get(s).cloned() {
                    let v = self.series(k)?;
                    if v.len() != f.params.len() {
                        return fail("E_ARITY", o.p);
                    }
                    for ((a, t), b) in v.into_iter().zip(f.params) {
                        self.required(a, t, self.g[b].t)?
                    }
                    match f.ret.len() {
                        0 => Void,
                        1 => f.ret[0],
                        _ => Pair,
                    }
                } else if s.starts_with("fmt.") {
                    if self.g.import.is_none() || self.find("fmt").is_some() {
                        return fail("E_NAME", (o.at.0, o.at.0 + 3));
                    }
                    self.fmt = true;
                    if s == "fmt.Scan" {
                        let a = arg()?;
                        if k.len() != 1 || self.g[a].s != "&" {
                            return fail("E_SCAN_TARGET", self.g[a].p);
                        }
                        let j = self.g[a].k[0];
                        if self.g[j].tag != "name" || self.lvalue(j)? != Int {
                            return fail("E_SCAN_TARGET", self.g[a].p);
                        }
                        self.one(j)?;
                    } else {
                        let vals = self.series(k)?;
                        if s == "fmt.Printf" {
                            let a = arg()?;
                            let Some(S(bytes)) = &self.g[a].c else {
                                return fail("E_FORMAT", self.g[a].p);
                            };
                            let (mut j, mut n) = (0, 1);
                            while j < bytes.len() {
                                if bytes[j] != b'%' {
                                    j += 1;
                                    continue;
                                }
                                let p = if self.g[a].tag == "literal"
                                    && bytes.is_ascii()
                                    && !self.g[a].s.contains('\\')
                                {
                                    let x = self.g[a].p.0 + 1 + j;
                                    (x, (x + 2).min(self.g[a].p.1 - 1))
                                } else if let Some(z) = self.g[a]
                                    .s
                                    .match_indices('%')
                                    .nth(bytes[..j].iter().filter(|&&b| b == b'%').count())
                                {
                                    let x = self.g[a].p.0 + z.0;
                                    (
                                        x,
                                        x + 1
                                            + self.g[a].s[z.0 + 1..]
                                                .chars()
                                                .next()
                                                .map_or(0, char::len_utf8),
                                    )
                                } else {
                                    self.g[a].p
                                };
                                match bytes.get(j + 1) {
                                    Some(b'%') => (),
                                    Some(b'd' | b'c')
                                        if vals.get(n).is_some_and(|v| v.1.numeric()) =>
                                    {
                                        n += 1
                                    }
                                    _ => return fail("E_FORMAT", p),
                                }
                                j += 2
                            }
                            if n != vals.len() {
                                return fail("E_FORMAT", o.at);
                            }
                        }
                        for (j, t) in vals {
                            if matches!(t, Arr(_) | Slice) {
                                return fail("E_TYPE", self.g[j].p);
                            }
                            self.required(j, t, t.typed())?
                        }
                    }
                    Void
                } else if s == "append" {
                    let parent = &self.g[o.parent];
                    if k.len() != 2
                        || parent.tag != "assign"
                        || parent.s != "="
                        || parent.k.len() != 2
                        || self.g[parent.k[0]].tag != "name"
                        || self.g[k[0]].tag != "name"
                        || self.g[parent.k[0]].s != self.g[k[0]].s
                    {
                        return fail("E_UNSUPPORTED", o.at);
                    }
                    let a = self.one(k[0])?;
                    self.required(k[0], a, Slice)?;
                    let b = self.one(k[1])?;
                    self.required(k[1], b, Int)?;
                    Slice
                } else if matches!(s, "len" | "cap" | "int" | "rune" | "byte") {
                    if k.len() != 1 {
                        return fail("E_ARITY", o.p);
                    }
                    let a = arg()?;
                    let t = self.one(a)?;
                    if matches!(s, "len" | "cap") {
                        if !matches!(t, Arr(_) | Slice) && !(s == "len" && t == Str) {
                            return fail("E_TYPE", o.at);
                        }
                        if let Arr(n) = t
                            && self.g[a].tag == "name"
                        {
                            c = Some(number(n))
                        }
                        if let Some(S(b)) = &self.g[a].c {
                            c = Some(number(b.len()))
                        }
                        Int
                    } else {
                        if !t.numeric() {
                            return fail("E_TYPE", self.g[a].p);
                        }
                        let z = match s {
                            "int" => Int,
                            "rune" => Rune,
                            _ => Byte,
                        };
                        if let Some(v) = self.g[a].c.clone() {
                            c = Some(cast(v, z, true, self.g[a].p)?)
                        }
                        z
                    }
                } else {
                    return fail("E_NAME", o.at);
                }
            }
            _ => return fail("E_SYNTAX", o.p),
        };
        self.g.a[i].t = t;
        self.g.a[i].c = c;
        Ok(t)
    }
    fn lvalue(&mut self, i: I) -> R<T> {
        let n = self.g[i].clone();
        if n.tag == "index" && self.g[n.k[0]].tag == "name" {
            let t = self.one(i)?;
            if t == Byte {
                return fail("E_STRING_WRITE", n.p);
            }
            return Ok(t);
        }
        if n.tag != "name" || n.s == "_" {
            return fail("E_TYPE", n.p);
        }
        let j = self.find(&n.s).ok_or(Fault("E_NAME", n.at))?;
        if self.g[j].c.is_some() {
            return fail("E_CONST_WRITE", n.at);
        }
        self.g.a[i].t = self.g[j].t;
        Ok(self.g[i].t)
    }
    fn assign(&mut self, i: I, vals: Vec<(I, T)>) -> R<()> {
        let o = self.g[i].clone();
        let k = &o.k;
        let count = if o.tag == "range" {
            k.len() - 1
        } else {
            let Arr(n) = o.t else { unreachable!() };
            n
        };
        if vals.len() != count {
            return fail(
                "E_ARITY",
                if k.len() == count + 1 {
                    self.g[k[count]].p
                } else {
                    o.at
                },
            );
        }
        let short = o.s == ":=";
        let mut names = Set::new();
        let mut new = vec![];
        for (&j, (a, t)) in k.iter().zip(vals) {
            let x = self.g[j].clone();
            if short && x.tag != "name" {
                return fail("E_SYNTAX", x.p);
            }
            if x.s == "_" {
                self.required(a, t, t.typed())?;
                continue;
            }
            if short && !names.insert(x.s.clone()) {
                return fail("E_DUPLICATE", x.p);
            }
            if short && !self.scopes.last().unwrap().contains_key(&x.s) {
                self.required(a, t, t.typed())?;
                new.push((j, t.typed()))
            } else {
                let ty = self.lvalue(j)?;
                self.required(a, t, ty)?
            }
        }
        if short && new.is_empty() {
            return fail("E_NO_NEW", o.at);
        }
        for (j, t) in new {
            self.declare(j, t, None)?
        }
        Ok(())
    }
    fn stmt(&mut self, i: I) -> R<bool> {
        let o = self.g[i].clone();
        let k = &o.k;
        self.m.cost(1, o.p)?;
        match o.tag {
            "block" => {
                self.scopes.push(Map::new());
                let b = self.body(i)?;
                self.scopes.pop();
                return Ok(b);
            }
            "declare" => {
                let mut t = o.t;
                let mut c = None;
                if k.len() > 1 {
                    let a = self.one(k[1])?;
                    if t == Void {
                        c = self.g[k[1]].c.clone();
                        if c.is_none() {
                            return fail("E_TYPE", self.g[k[1]].p);
                        }
                        t = a
                    } else {
                        self.required(k[1], a, t)?
                    }
                }
                self.declare(k[0], t, c)?
            }
            "assign" => {
                let Arr(n) = o.t else { unreachable!() };
                let vals = self.series(&k[n..])?;
                self.assign(i, vals)?
            }
            "inc" => {
                if !self.lvalue(k[0])?.numeric() {
                    return fail("E_TYPE", o.p);
                }
            }
            "call" => {
                self.expr(i)?;
                if !self.g.funcs.contains_key(&o.s) && !o.s.starts_with("fmt.") {
                    return fail("E_TYPE", o.p);
                }
            }
            "if" => {
                if self.one(k[0])? != Bool {
                    return fail("E_TYPE", self.g[k[0]].p);
                }
                let a = self.stmt(k[1])?;
                let b = k.len() == 3 && self.stmt(k[2])?;
                return Ok(a && b);
            }
            "for" => {
                self.scopes.push(Map::new());
                let a = self.g[k[0]].clone();
                if a.tag == "range" {
                    let v = *a.k.last().unwrap();
                    let t = self.one(v)?;
                    if t.numeric() {
                        return fail("E_UNSUPPORTED", a.at);
                    }
                    if !matches!(t, Arr(_) | Slice) {
                        return fail("E_TYPE", self.g[v].p);
                    }
                    if self.g[v].tag != "name"
                        || a.k.len() > 3
                        || a.k[..a.k.len() - 1]
                            .iter()
                            .any(|&j| self.g[j].tag != "name")
                    {
                        return fail("E_UNSUPPORTED", a.at);
                    }
                    self.assign(k[0], vec![(v, Int); a.k.len() - 1])?
                } else if k[0] != 0 {
                    if a.tag != "assign" || a.t != Arr(1) || self.g[a.k[0]].tag != "name" {
                        return fail("E_UNSUPPORTED", a.p);
                    }
                    self.stmt(k[0])?;
                    if !self.g[a.k[0]].t.numeric() {
                        return fail("E_TYPE", a.p);
                    }
                }
                if k[1] != 0 && self.one(k[1])? != Bool {
                    return fail("E_TYPE", self.g[k[1]].p);
                }
                if k[2] != 0 {
                    let x = &self.g[k[2]];
                    if !matches!(x.tag, "inc" | "assign") || x.s == ":=" {
                        return fail("E_UNSUPPORTED", x.p);
                    }
                    self.stmt(k[2])?;
                }
                self.stmt(k[3])?;
                self.scopes.pop();
                return Ok(k[1] == 0 && a.tag != "range");
            }
            "return" => {
                let v = self.series(k)?;
                if v.len() != self.ret.len() {
                    return fail("E_ARITY", o.at);
                }
                for ((a, t), &r) in v.into_iter().zip(&self.ret) {
                    self.required(a, t, r)?
                }
                return Ok(true);
            }
            _ => return fail("E_SYNTAX", o.p),
        }
        Ok(false)
    }
    fn body(&mut self, i: I) -> R<bool> {
        let mut b = false;
        for j in self.g[i].k.clone() {
            b = self.stmt(j)?
        }
        Ok(b)
    }
}
pub fn check(g: &mut Tree, m: &mut Meter) -> R<()> {
    let mut a = Check {
        g,
        m,
        unused: Set::new(),
        scopes: vec![],
        ret: vec![],
        fmt: false,
        strings: 0,
    };
    for s in a.g.order.clone() {
        let f = a.g.funcs[&s].clone();
        a.scopes.push(Map::new());
        for j in f.params {
            a.declare(j, a.g[j].t, None)?
        }
        a.ret = f.ret;
        if !a.body(f.body)? && !a.ret.is_empty() {
            let end = a.g[f.body].p.1;
            return fail("E_RETURN", (end - 1, end));
        }
        a.scopes.pop();
    }
    if let Some(p) = a.g.import
        && !a.fmt
    {
        return fail("E_UNUSED", p);
    }
    if let Some(&(p, _)) = a.unused.first() {
        return fail("E_UNUSED", p);
    }
    Ok(())
}
