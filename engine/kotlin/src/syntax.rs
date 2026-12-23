use super::*;
#[derive(Clone, Debug)]
pub struct Token(pub String, pub usize, pub usize);
impl Token {
    pub fn err(&self, c: Code) -> Fault {
        Fault(c, self.1, self.2, 0)
    }
}
fn word(x: u8) -> bool {
    x.is_ascii_alphabetic() || x == b'_'
}
struct Scanner<'a> {
    s: &'a str,
    i: usize,
    out: Vec<Token>,
    comments: bool,
}
impl Scanner<'_> {
    fn push(&mut self, l: usize) {
        self.out
            .push(Token(self.s[l..self.i].to_owned(), l, self.i))
    }
    fn ident(&mut self) {
        let b = self.s.as_bytes();
        let l = self.i;
        while self.i < b.len() && (word(b[self.i]) || b[self.i].is_ascii_digit()) {
            self.i += 1
        }
        self.push(l)
    }
    fn scan(&mut self, d: usize) -> R<()> {
        let b = self.s.as_bytes();
        if d > 64 {
            return Err(Fault("E_DEPTH_LIMIT", self.i, self.i, 0));
        }
        let mut nesting = 0;
        while self.i < b.len() {
            let l = self.i;
            let x = b[l];
            let tail = &self.s[l..];
            if x.is_ascii_whitespace() {
                self.i += 1;
                continue;
            }
            if tail.starts_with("//") {
                self.comments = true;
                self.i += tail.find(['\r', '\n']).unwrap_or(tail.len());
                continue;
            }
            if word(x) {
                self.ident();
                continue;
            }
            self.i += 1;
            if x == b'"' {
                self.push(l);
                loop {
                    let start = self.i;
                    let mut chunk = String::new();
                    while self.i < b.len() && !matches!(b[self.i], b'"' | b'$' | b'\r' | b'\n') {
                        let at = self.i;
                        let mut ch = self.s[at..].chars().next().unwrap();
                        self.i += ch.len_utf8();
                        if ch == '\\' {
                            let Some(c) = self.s[self.i..].chars().next() else {
                                return Err(Fault("E_LEX", at, self.i, 0));
                            };
                            self.i += c.len_utf8();
                            ch = match c {
                                't' => '\t',
                                'n' => '\n',
                                'r' => '\r',
                                '\\' | '"' | '$' => c,
                                _ => return Err(Fault("E_LEX", at, self.i, 0)),
                            }
                        }
                        chunk.push(ch)
                    }
                    if start < self.i {
                        self.out.push(Token(format!("#{chunk}"), start, self.i))
                    }
                    let start = self.i;
                    match b.get(start) {
                        Some(b'"') => {
                            self.i += 1;
                            self.push(start);
                            break;
                        }
                        Some(b'$') => {
                            self.i += 1;
                            if b.get(self.i) == Some(&b'{') {
                                self.i += 1;
                                self.push(start);
                                self.scan(d + 1)?
                            } else if b.get(self.i).is_some_and(|x| word(*x)) {
                                self.push(start);
                                self.ident()
                            } else {
                                self.out.push(Token("#$".into(), start, self.i))
                            }
                        }
                        _ => return Err(Fault("E_LEX", l, self.i, 0)),
                    }
                }
                continue;
            }
            if x == b'{' {
                nesting += 1
            }
            if x == b'}' {
                if d > 0 && nesting == 0 {
                    self.push(l);
                    return Ok(());
                }
                nesting -= 1
            }
            if x.is_ascii_digit() {
                while self.i < b.len() && b[self.i].is_ascii_digit() {
                    self.i += 1
                }
            } else if [
                "?.", "?:", "==", "!=", "<=", ">=", "..", "&&", "||", "->", "!!", "++", "--", "+=",
                "-=", "::", "/*",
            ]
            .iter()
            .any(|op| tail.starts_with(op))
            {
                self.i += 1
            } else if !b"{}:;+-*/%!=<>()[].,?".contains(&x) {
                return Err(Fault(
                    if x.is_ascii() {
                        "E_LEX"
                    } else {
                        "E_UNSUPPORTED"
                    },
                    l,
                    l + tail.chars().next().unwrap().len_utf8(),
                    0,
                ));
            }
            self.push(l)
        }
        Ok(())
    }
}
pub type Id = usize;
#[derive(Clone, Debug, Default)]
pub struct Node {
    pub kind: Code,
    pub text: String,
    pub kids: Vec<Id>,
    pub ty: String,
    pub l: usize,
    pub r: usize,
    pub at: usize,
    pub end: usize,
    pub parent: Id,
    height: usize,
}
#[derive(Default)]
pub struct Tree {
    pub nodes: Vec<Node>,
    pub fun: BTreeMap<String, Id>,
    pub mapped: bool,
}
impl Tree {
    pub fn fault(&self, id: Id, c: Code) -> Fault {
        let n = &self.nodes[id];
        Fault(c, n.l, n.r, id)
    }
    pub fn focus(&self, id: Id, c: Code) -> Fault {
        let n = &self.nodes[id];
        Fault(c, n.at, n.end, id)
    }
    pub fn map(&self) -> J {
        J::Array(self.nodes.iter().enumerate().skip(1).map(|(id,n)|json!({"id":id,"kind":n.kind,"parentId":(n.parent!=0).then_some(n.parent),"byteRange":{"start":n.l,"end":n.r}})).collect())
    }
}
struct Parser<'a> {
    s: &'a str,
    t: Vec<Token>,
    pos: usize,
    a: &'a mut Tree,
    depth: usize,
    branches: usize,
}
impl Parser<'_> {
    fn tok(&self) -> &Token {
        &self.t[self.pos]
    }
    fn see(&self) -> &str {
        &self.tok().0
    }
    fn pop(&mut self) -> Token {
        let x = self.tok().clone();
        if !x.0.is_empty() {
            self.pos += 1
        }
        x
    }
    fn eat(&mut self, v: &str) -> bool {
        if self.see() == v {
            self.pop();
            true
        } else {
            false
        }
    }
    fn need(&mut self, v: &str) -> R<()> {
        if !self.eat(v) {
            return Err(self.tok().err("E_SYNTAX"));
        }
        Ok(())
    }
    fn name(&mut self) -> R<Token> {
        let x = self.pop();
        if !x.0.as_bytes().first().is_some_and(|c| word(*c))
            || matches!(
                &*x.0,
                "_" | "if"
                    | "else"
                    | "while"
                    | "for"
                    | "in"
                    | "when"
                    | "var"
                    | "val"
                    | "return"
                    | "true"
                    | "false"
                    | "null"
                    | "fun"
                    | "is"
                    | "as"
                    | "this"
                    | "super"
            )
        {
            return Err(x.err("E_SYNTAX"));
        }
        Ok(x)
    }
    fn new_line(&self) -> bool {
        self.pos > 0 && self.s[self.t[self.pos - 1].2..self.tok().1].contains(['\r', '\n'])
    }
    fn sep(&mut self) -> R<()> {
        if self.eat(";") {
            while self.eat(";") {}
        } else if !self.new_line() && !matches!(self.see(), "}" | "") {
            return Err(self.tok().err("E_SYNTAX"));
        }
        Ok(())
    }
    fn add(&mut self, k: Code, t: Token, kids: Vec<Id>, ty: String) -> R<Id> {
        let id = self.a.nodes.len();
        let mut l = t.1;
        let mut h = 0;
        for &i in &kids {
            let child = &mut self.a.nodes[i];
            child.parent = id;
            l = l.min(child.l);
            h = h.max(child.height)
        }
        if matches!(
            k,
            "binary" | "prefix" | "access" | "index" | "call" | "if" | "when"
        ) {
            h += 1
        }
        if h > 64 {
            return Err(t.err("E_DEPTH_LIMIT"));
        }
        let r = self.t[self.pos - 1].2;
        self.a.nodes.push(Node {
            kind: k,
            text: t.0,
            kids,
            ty,
            l,
            r,
            at: t.1,
            end: t.2,
            parent: 0,
            height: h,
        });
        Ok(id)
    }
    fn node(&mut self, k: Code, t: Token, kids: Vec<Id>) -> R<Id> {
        self.add(k, t, kids, String::new())
    }
    fn enter(&mut self) -> R<()> {
        self.depth += 1;
        if self.depth > 64 {
            return Err(self.tok().err("E_DEPTH_LIMIT"));
        }
        Ok(())
    }
    fn ty(&mut self) -> R<String> {
        let t = self.name()?;
        let mut v = t.0.clone();
        match &*v {
            "String" | "Boolean" | "Int" => {
                if self.eat("?") {
                    v.push('?')
                }
            }
            "List" | "MutableList" => {
                self.a.mapped = false;
                self.need("<")?;
                if !self.eat("Int") {
                    return Err(self.tok().err("E_UNSUPPORTED"));
                }
                self.need(">")?;
                v += "<Int>"
            }
            "Unit" => self.a.mapped = false,
            _ => return Err(t.err("E_UNSUPPORTED")),
        }
        Ok(v)
    }
    fn program(&mut self) -> R<()> {
        while !self.see().is_empty() {
            if !self.eat("fun") {
                return Err(self.tok().err("E_UNSUPPORTED"));
            }
            let start = self.t[self.pos - 1].1;
            let name = self.name()?;
            if self.see() == "." {
                return Err(name.err("E_UNSUPPORTED"));
            }
            if self.a.fun.len() >= 32 {
                return Err(name.err("E_FUNCTION_LIMIT"));
            }
            if let Some(&i) = self.a.fun.get(&name.0) {
                return Err(self.a.focus(
                    i,
                    if name.0 == "main" {
                        "E_ENTRY"
                    } else {
                        "E_UNSUPPORTED"
                    },
                ));
            }
            if name.0 != "main" {
                self.a.mapped = false
            }
            self.need("(")?;
            let mut args = vec![];
            if !self.eat(")") {
                loop {
                    let param = self.name()?;
                    self.need(":")?;
                    let ty = self.ty()?;
                    if ty.contains("List") || ty == "Unit" {
                        return Err(param.err("E_UNSUPPORTED"));
                    }
                    if args.len() >= 8 {
                        return Err(param.err("E_ARITY"));
                    }
                    args.push(self.add("param", param, vec![], ty)?);
                    if self.eat(")") {
                        break;
                    }
                    if self.see() == "=" {
                        return Err(self.tok().err("E_UNSUPPORTED"));
                    }
                    self.need(",")?
                }
            }
            let ty = if self.eat(":") {
                self.ty()?
            } else {
                "Unit".into()
            };
            if name.0 == "main" && (!args.is_empty() || ty != "Unit") {
                return Err(name.err("E_ENTRY"));
            }
            if self.see() == "=" || ty.contains("List") {
                return Err(self.tok().err("E_UNSUPPORTED"));
            }
            args.push(self.block()?);
            let id = self.add("fun", name.clone(), args, ty)?;
            self.a.nodes[id].l = start;
            self.a.fun.insert(name.0, id);
            self.sep()?
        }
        if !self.a.fun.contains_key("main") {
            return Err(Fault("E_ENTRY", 0, 0, 0));
        }
        Ok(())
    }
    fn block(&mut self) -> R<Id> {
        let b = self.tok().clone();
        self.need("{")?;
        let mut kids = vec![];
        while !self.eat("}") {
            let x = self.tok().clone();
            let id = match &*x.0 {
                "val" | "var" => {
                    self.pop();
                    let name = self.name()?;
                    let ty = if self.eat(":") {
                        self.ty()?
                    } else {
                        String::new()
                    };
                    self.need("=")?;
                    let e = self.expr(0)?;
                    let i =
                        self.add(if x.0 == "val" { "val" } else { "var" }, name, vec![e], ty)?;
                    self.a.nodes[i].l = x.1;
                    i
                }
                "return" => {
                    self.pop();
                    let mut args = vec![];
                    if !matches!(self.see(), "}" | ";") && !self.new_line() {
                        args.push(self.expr(0)?)
                    }
                    self.node("return", x, args)?
                }
                "for" | "while" => {
                    self.a.mapped = false;
                    self.pop();
                    self.need("(")?;
                    let is_for = x.0 == "for";
                    let name = if is_for {
                        let n = self.name()?;
                        self.need("in")?;
                        n
                    } else {
                        x.clone()
                    };
                    let cond = self.expr(0)?;
                    self.need(")")?;
                    self.enter()?;
                    let body = self.block()?;
                    self.depth -= 1;
                    let id =
                        self.node(if is_for { "for" } else { "while" }, name, vec![cond, body])?;
                    self.a.nodes[id].l = x.1;
                    id
                }
                "fun" => return Err(x.err("E_UNSUPPORTED")),
                _ => {
                    let left = self.expr(0)?;
                    if self.eat("=") {
                        self.a.mapped = false;
                        let rhs = self.expr(0)?;
                        self.node("assign", x, vec![left, rhs])?
                    } else {
                        left
                    }
                }
            };
            kids.push(id);
            self.sep()?
        }
        self.node("block", b, kids)
    }
    fn sub(&mut self, p: u8) -> R<Id> {
        self.enter()?;
        let id = self.expr(p)?;
        self.depth -= 1;
        Ok(id)
    }
    fn arm(&mut self) -> R<Id> {
        if self.see() == "{" {
            self.block()
        } else {
            self.expr(0)
        }
    }
    fn expr(&mut self, p: u8) -> R<Id> {
        let t = self.pop();
        let mut left = match &*t.0 {
            "(" => {
                let e = self.sub(0)?;
                self.need(")")?;
                self.node("group", t, vec![e])?
            }
            "if" => {
                self.enter()?;
                self.branches += 1;
                if self.branches > 1 {
                    self.a.mapped = false
                }
                self.need("(")?;
                let cond = self.expr(0)?;
                self.need(")")?;
                let mut v = vec![cond, self.arm()?];
                if self.eat("else") {
                    v.push(self.arm()?)
                } else {
                    self.a.mapped = false
                }
                self.branches -= 1;
                self.depth -= 1;
                self.node("if", t, v)?
            }
            "when" => {
                self.enter()?;
                self.a.mapped = false;
                self.need("{")?;
                let mut v = vec![];
                while !self.eat("else") {
                    if self.see() == "}" {
                        return Err(t.err("E_BRANCH"));
                    }
                    v.push(self.expr(0)?);
                    self.need("->")?;
                    v.push(self.arm()?);
                    self.sep()?
                }
                self.need("->")?;
                v.push(self.arm()?);
                self.eat(";");
                self.need("}")?;
                self.depth -= 1;
                self.node("when", t, v)?
            }
            "-" if self.see() == "2147483648" => {
                self.pop();
                self.node("int", Token("-2147483648".into(), t.1, t.2), vec![])?
            }
            "-" | "!" | "+" => {
                let e = self.sub(12)?;
                if t.0 != "-" || self.a.nodes[e].kind != "int" {
                    self.a.mapped = false
                }
                self.node("prefix", t, vec![e])?
            }
            "true" | "false" | "null" => self.node("literal", t, vec![])?,
            "\"" => {
                let mut v = vec![];
                while !self.eat("\"") {
                    let u = self.pop();
                    let next = match &*u.0 {
                        "$" => {
                            self.a.mapped = false;
                            let name = self.name()?;
                            self.node("name", name, vec![])?
                        }
                        "$\u{7b}" => {
                            self.a.mapped = false;
                            let e = self.sub(0)?;
                            self.need("}")?;
                            e
                        }
                        s if s.starts_with('#') => self.node("text", u, vec![])?,
                        _ => return Err(u.err("E_LEX")),
                    };
                    v.push(next)
                }
                self.node("string", t, v)?
            }
            "{" => return Err(t.err("E_UNSUPPORTED")),
            s if s.as_bytes().first().is_some_and(u8::is_ascii_digit) => {
                if s.parse::<i32>().is_err() || s.starts_with('0') && s.len() > 1 {
                    return Err(t.err("E_LITERAL"));
                }
                self.node("int", t, vec![])?
            }
            s if s.as_bytes().first().is_some_and(|x| word(*x)) => {
                if matches!(s, "mutableListOf" | "listOf") && self.see() == "<" {
                    return Err(self.tok().err("E_UNSUPPORTED"));
                }
                if self.eat("(") {
                    if !matches!(s, "readlnOrNull" | "print" | "println") {
                        self.a.mapped = false
                    }
                    let mut v = vec![];
                    if !self.eat(")") {
                        loop {
                            v.push(self.sub(0)?);
                            if self.eat(")") {
                                break;
                            }
                            self.need(",")?
                        }
                    }
                    self.node("call", t, v)?
                } else {
                    self.node("name", t, vec![])?
                }
            }
            _ => return Err(t.err("E_SYNTAX")),
        };
        loop {
            let op = self.tok().clone();
            if matches!(&*op.0, "." | "?.") {
                self.pop();
                let m = self.name()?;
                if op.0 == "." || m.0 != "length" {
                    self.a.mapped = false
                }
                match &*m.0 {
                    "toIntOrNull" => {
                        self.need("(")?;
                        self.need(")")?
                    }
                    "size" | "length" => {}
                    _ => return Err(m.err("E_UNSUPPORTED")),
                }
                let member = self.node("member", m, vec![])?;
                left = self.node("access", op, vec![left, member])?;
                continue;
            }
            if self.eat("[") {
                self.a.mapped = false;
                let i = self.sub(0)?;
                self.need("]")?;
                left = self.node("index", op, vec![left, i])?;
                continue;
            }
            let q = match &*op.0 {
                "||" => 1,
                "&&" => 2,
                "==" | "!=" => 3,
                "<" | ">" | "<=" | ">=" => 4,
                "in" => 5,
                "?:" => 6,
                "until" => 7,
                ".." => 8,
                "+" | "-" => 9,
                "*" | "/" | "%" => 10,
                _ => break,
            };
            if q < p {
                break;
            }
            if !matches!(q, 3 | 4 | 6) {
                self.a.mapped = false
            }
            self.pop();
            let rhs = self.sub(if q == 6 { q } else { q + 1 })?;
            left = self.node("binary", op, vec![left, rhs])?
        }
        Ok(left)
    }
}
pub fn parse(s: &str, m: &mut budget::Meter) -> R<Tree> {
    let mut scan = Scanner {
        s,
        i: 0,
        out: vec![],
        comments: false,
    };
    scan.scan(0)?;
    fuel(m, scan.out.len())?;
    for t in &scan.out {
        if matches!(
            &*t.0,
            "android"
                | "launch"
                | "java"
                | "Thread"
                | "!!"
                | "File"
                | "Socket"
                | "import"
                | "class"
                | "object"
                | "suspend"
                | "break"
                | "continue"
                | "step"
                | "downTo"
                | "++"
                | "--"
                | "+="
                | "-="
                | "::"
                | "/*"
                | "package"
                | "interface"
                | "try"
                | "throw"
                | "is"
                | "as"
                | "this"
                | "super"
                | "do"
                | "typealias"
                | "typeof"
                | "kotlinx"
                | "_"
        ) {
            return Err(t.err("E_UNSUPPORTED"));
        }
    }
    scan.out.push(Token(String::new(), s.len(), s.len()));
    let mut tree = Tree {
        nodes: vec![Node::default()],
        mapped: !scan.comments,
        ..Default::default()
    };
    Parser {
        s,
        t: scan.out,
        pos: 0,
        a: &mut tree,
        depth: 0,
        branches: 0,
    }
    .program()
    .map_err(|f| Fault(f.0, f.1, f.2, 0))?;
    fuel(m, tree.nodes.len())?;
    Ok(tree)
}
