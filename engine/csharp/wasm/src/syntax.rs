use super::*;
#[derive(Clone, Debug)]
struct Token(String, usize, usize);
fn lex(s: &str) -> R<(Vec<Token>, bool)> {
    let b = s.as_bytes();
    let mut i = 0;
    let mut out = vec![];
    let mut comment = false;
    while i < s.len() {
        let a = i;
        let c = b[i];
        i += 1;
        if c.is_ascii_whitespace() {
            continue;
        }
        if s[a..].starts_with("//") {
            comment = true;
            i = a + s[a..].find(['\r', '\n']).unwrap_or(s.len() - a);
            continue;
        }
        if s[a..].starts_with("/*") {
            comment = true;
            i += 1;
            i += s[i..].find("*/").ok_or(("E_SYNTAX", a, a + 2))? + 2;
            continue;
        }
        if c == b'"' {
            loop {
                match b.get(i) {
                    None | Some(b'\r' | b'\n') => return Err(("E_SYNTAX", a, i)),
                    Some(b'"') => {
                        i += 1;
                        break;
                    }
                    Some(b'\\') => {
                        i += 1;
                        if !matches!(b.get(i), Some(b'n' | b't' | b'r' | b'"' | b'\\')) {
                            return Err((
                                "E_ESCAPE",
                                i - 1,
                                i + s[i..].chars().next().map_or(0, char::len_utf8),
                            ));
                        }
                    }
                    _ => {}
                }
                i += 1;
            }
        } else if c == b'_' || c.is_ascii_alphabetic() {
            while i < b.len() && (b[i].is_ascii_alphanumeric() || b[i] == b'_') {
                i += 1
            }
            over("identifierChars", i - a).map_err(|e| (e, a, i))?;
        } else if c.is_ascii_digit() {
            while i < b.len() && b[i].is_ascii_digit() {
                i += 1
            }
            if b.get(i)
                .is_some_and(|x| x.is_ascii_alphabetic() || *x == b'.')
            {
                return Err(("E_UNSUPPORTED_NUMBER", a, i + 1));
            }
        } else if !c.is_ascii() {
            return Err((
                "E_UNSUPPORTED",
                a,
                a + s[a..].chars().next().unwrap().len_utf8(),
            ));
        } else if matches!(
            s.get(a..i + 1),
            Some(
                "<=" | ">="
                    | "=="
                    | "!="
                    | "&&"
                    | "||"
                    | "++"
                    | "--"
                    | "+="
                    | "-="
                    | "*="
                    | "/="
                    | "=>"
                    | "%="
            )
        ) {
            i += 1
        }
        let w = &s[a..i];
        let err = match w {
            "decimal" | "float" | "double" | "byte" | "short" | "long" | "uint" | "ulong"
            | "sbyte" | "ushort" => "E_UNSUPPORTED_NUMBER",
            "char" | "'" => "E_UNSUPPORTED_CHAR",
            "try" | "catch" | "finally" | "throw" => "E_UNSUPPORTED_EXCEPTION",
            "ref" | "in" | "out" => "E_UNSUPPORTED_REF",
            "async" | "await" => "E_UNSUPPORTED_ASYNC",
            "const" => "E_UNSUPPORTED_CONST",
            "switch" => "E_UNSUPPORTED_SWITCH",
            "typeof" => "E_UNSUPPORTED_REFLECTION",
            "++" | "--" | "+=" | "-=" | "*=" | "/=" | "%=" | "=>" | "do" | "$" | "@"
            | "foreach" | "enum" | "struct" | "interface" | "public" | "private" | "protected"
            | "internal" | "object" | "readonly" | "sealed" | "abstract" | "as" | "base"
            | "case" | "default" | "delegate" | "event" | "explicit" | "extern" | "fixed"
            | "goto" | "implicit" | "is" | "lock" | "operator" | "override" | "params"
            | "sizeof" | "stackalloc" | "this" | "unsafe" | "virtual" | "volatile" | "~" | "^"
            | "|" | "&" => "E_UNSUPPORTED",
            _ => "",
        };
        if !err.is_empty() {
            return Err((err, a, i));
        }
        out.push(Token(w.into(), a, i));
        over("tokens", out.len()).map_err(|e| (e, a, i))?;
    }
    out.push(Token("".into(), s.len(), s.len()));
    Ok((out, comment))
}
#[derive(Debug)]
pub struct Node {
    pub k: Code,
    pub v: String,
    pub t: String,
    pub a: usize,
    pub b: usize,
    pub id: usize,
    pub kids: Vec<Node>,
    height: usize,
}
impl Node {
    pub fn err(&self, e: Code) -> (Code, usize, usize) {
        (e, self.a, self.b)
    }
    pub fn check(&self, ok: bool, e: Code) -> R<()> {
        if ok { Ok(()) } else { Err(self.err(e)) }
    }
    pub fn guard(&self, key: &str, n: usize) -> R<()> {
        over(key, n).map_err(|e| self.err(e))
    }
    fn number(&mut self, parent: Option<usize>, nodes: &mut Vec<J>) {
        self.id = nodes.len() + 1;
        nodes.push(json!({"id":self.id,"parentId":parent,"kind":self.k,"byteRange":{"start":self.a,"end":self.b}}));
        for n in &mut self.kids {
            n.number(Some(self.id), nodes)
        }
    }
}
pub struct Program {
    pub funcs: Vec<Node>,
    pub nodes: Vec<J>,
    pub reason: String,
    pub entry: Code,
}
struct Parser {
    ts: Vec<Token>,
    i: usize,
    using: bool,
    reason: String,
}
impl Parser {
    fn token(&self, n: usize) -> &str {
        self.ts.get(self.i + n).map_or("", |t| t.0.as_str())
    }
    fn w(&self) -> &str {
        self.token(0)
    }
    fn err(&self, e: Code) -> (Code, usize, usize) {
        let t = &self.ts[self.i];
        (e, t.1, t.2)
    }
    fn pop(&mut self) -> String {
        let v = self.w().to_string();
        if !v.is_empty() {
            self.i += 1
        }
        v
    }
    fn eat(&mut self, x: &str) -> bool {
        if self.w() == x {
            self.pop();
            true
        } else {
            false
        }
    }
    fn need(&mut self, x: &str) -> R<()> {
        if self.eat(x) {
            Ok(())
        } else {
            Err(self.err("E_SYNTAX"))
        }
    }
    fn code(&mut self, r: &str) {
        if self.reason.is_empty() {
            self.reason = r.into()
        }
    }
    fn depth(&self, d: usize) -> R<()> {
        over("syntaxDepth", d).map_err(|e| self.err(e))
    }
    fn make(&self, a: usize, k: Code, v: &str, t: &str, kids: Vec<Node>) -> R<Node> {
        let height = 1 + kids.iter().map(|x| x.height).max().unwrap_or_default();
        let n = Node {
            k,
            v: v.into(),
            t: t.into(),
            a: self.ts[a].1,
            b: self.ts[self.i - 1].2,
            id: 0,
            kids,
            height,
        };
        n.guard("syntaxDepth", height)?;
        Ok(n)
    }
    fn ident(&mut self) -> R<String> {
        if !self
            .w()
            .starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
            || matches!(
                self.w(),
                "using"
                    | "namespace"
                    | "class"
                    | "static"
                    | "void"
                    | "int"
                    | "bool"
                    | "string"
                    | "true"
                    | "false"
                    | "null"
                    | "break"
                    | "continue"
                    | "if"
                    | "else"
                    | "for"
                    | "while"
                    | "return"
                    | "new"
                    | "checked"
                    | "unchecked"
                    | "var"
            )
        {
            Err(self.err("E_SYNTAX"))
        } else {
            Ok(self.pop())
        }
    }
    fn ty(&mut self) -> R<String> {
        if !matches!(self.w(), "int" | "bool" | "string" | "var" | "void") {
            return Err(self.err("E_UNSUPPORTED"));
        }
        let mut t = self.pop();
        if self.eat("[") {
            self.code("array");
            if t != "int" || !self.eat("]") || self.w() == "[" {
                return Err(self.err("E_UNSUPPORTED_ARRAY"));
            }
            t += "[]"
        }
        if self.w() == "?" {
            return Err(self.err("E_NULLABLE"));
        }
        Ok(t)
    }
    fn lib(&self) -> (Code, usize, usize) {
        let code = match self.w() {
            "IO" | "File" => "E_UNSUPPORTED_FILE",
            "Diagnostics" | "Process" => "E_UNSUPPORTED_PROCESS",
            "Windows" => "E_UNSUPPORTED_UI",
            "Net" => "E_UNSUPPORTED_NETWORK",
            "Threading" | "Thread" => "E_UNSUPPORTED_THREAD",
            "Reflection" => "E_UNSUPPORTED_REFLECTION",
            _ => "E_UNSUPPORTED_LIBRARY",
        };
        self.err(code)
    }
    fn program(mut self) -> R<Program> {
        if self.eat("using") {
            if !self.eat("System") {
                return Err(self.err("E_UNSUPPORTED_PACKAGE"));
            }
            if self.eat(".") {
                return Err(self.lib());
            }
            self.need(";")?;
            self.using = true
        }
        if self.w() == "using" {
            return Err(self.err("E_UNSUPPORTED_PACKAGE"));
        }
        let ns = self.eat("namespace");
        if ns {
            self.code("namespace");
            self.ident()?;
            self.need("{")?
        }
        let mut funcs = vec![];
        let entry;
        if self.eat("class") {
            entry = "Main";
            if !self.eat("Program") {
                return Err(self.err("E_ENTRY"));
            }
            self.need("{")?;
            while self.w() != "}" {
                let a = self.i;
                if !self.eat("static") {
                    return Err(self.err("E_ENTRY"));
                }
                let t = self.ty()?;
                let name = self.ident()?;
                self.need("(")?;
                if name == "Main" {
                    if t != "void" || self.w() != ")" {
                        return Err(self.err("E_ENTRY"));
                    }
                } else {
                    self.code("method")
                }
                let mut parts = vec![];
                if !self.eat(")") {
                    loop {
                        let p = self.i;
                        let ty = self.ty()?;
                        let id = self.ident()?;
                        parts.push(self.make(p, "parameter", &id, &ty, vec![])?);
                        if parts.len() > 8 {
                            return Err(self.err("E_PARAM_LIMIT"));
                        }
                        if !self.eat(",") {
                            break;
                        }
                    }
                    self.need(")")?
                }
                parts.push(self.block(2)?);
                let f = self.make(a, "method", &name, &t, parts)?;
                f.guard("methods", funcs.len() + 1)?;
                f.check(!funcs.iter().any(|o: &Node| o.v == name), "E_DUPLICATE")?;
                funcs.push(f)
            }
            self.need("}")?;
            if ns {
                self.need("}")?
            }
            if !self.w().is_empty() || !funcs.iter().any(|o| o.v == "Main") {
                return Err(self.err("E_ENTRY"));
            }
        } else {
            entry = "top";
            if ns || self.w().is_empty() {
                return Err(self.err("E_ENTRY"));
            }
            let a = self.i;
            let mut body = vec![];
            while !self.w().is_empty() {
                body.push(self.stmt(3)?)
            }
            let block = self.make(a, "block", "", "", body)?;
            funcs.push(self.make(a, "method", "Main", "void", vec![block])?)
        }
        let mut nodes = vec![];
        for n in &mut funcs {
            n.number(None, &mut nodes)
        }
        Ok(Program {
            funcs,
            nodes,
            reason: self.reason,
            entry,
        })
    }
    fn block(&mut self, d: usize) -> R<Node> {
        self.depth(d)?;
        let a = self.i;
        self.need("{")?;
        let mut kids = vec![];
        while !self.eat("}") {
            kids.push(self.stmt(d + 1)?)
        }
        self.make(a, "block", "", "", kids)
    }
    fn stmt(&mut self, d: usize) -> R<Node> {
        self.depth(d)?;
        let a = self.i;
        match self.w() {
            "{" => self.block(d),
            "class" | "namespace" => Err(self.err("E_ENTRY")),
            "if" | "while" | "for" => {
                let k = match self.w() {
                    "if" => "if",
                    "for" => "for",
                    _ => "while",
                };
                self.pop();
                self.need("(")?;
                let mut kids = vec![];
                if k == "for" {
                    self.code("for");
                    if self.w() != "int" {
                        return Err(self.err("E_UNSUPPORTED"));
                    }
                    let decl = self.stmt(d + 1)?;
                    decl.check(
                        decl.k == "declare" && decl.t == "int" && decl.kids.len() == 1,
                        "E_TYPE",
                    )?;
                    kids.push(decl)
                }
                kids.push(self.expr(0, d + 1)?);
                if k == "for" {
                    self.need(";")?;
                    kids.push(self.simple(d + 1, false)?)
                }
                self.need(")")?;
                kids.push(self.block(d + 1)?);
                if k == "if" && self.eat("else") {
                    kids.push(self.block(d + 1)?)
                }
                self.make(a, k, "", "", kids)
            }
            "break" | "continue" | "return" => {
                self.code("jump");
                let op = self.pop();
                let mut kids = vec![];
                if op == "return" && self.w() != ";" {
                    kids.push(self.expr(0, d + 1)?)
                }
                self.need(";")?;
                self.make(a, "jump", &op, "", kids)
            }
            "int" | "bool" | "string" | "var" if self.token(1) != "." => {
                let ty = self.ty()?;
                if ty == "var" {
                    self.code("var")
                }
                let id = self.ident()?;
                let mut kids = vec![];
                if self.eat("=") {
                    let p = self.i;
                    if self.eat("{") {
                        self.code("array");
                        let mut args = vec![];
                        loop {
                            args.push(self.expr(0, d + 2)?);
                            if !self.eat(",") {
                                break;
                            }
                        }
                        self.need("}")?;
                        kids.push(self.make(p, "array", "", "", args)?)
                    } else {
                        kids.push(self.expr(0, d + 1)?)
                    }
                }
                self.need(";")?;
                self.make(a, "declare", &id, &ty, kids)
            }
            _ => self.simple(d, true),
        }
    }
    fn simple(&mut self, d: usize, semi: bool) -> R<Node> {
        let a = self.i;
        let lhs = self.expr(0, d + 1)?;
        let (k, kids) = if self.eat("=") {
            ("assign", vec![lhs, self.expr(0, d + 1)?])
        } else if semi && lhs.k == "call" {
            ("invoke", vec![lhs])
        } else {
            return Err(self.err("E_SYNTAX"));
        };
        if semi {
            self.need(";")?
        }
        self.make(a, k, "", "", kids)
    }
    fn expr(&mut self, min: u8, d: usize) -> R<Node> {
        self.depth(d)?;
        let a = self.i;
        let mut lhs = match self.w() {
            "(" => {
                self.pop();
                let n = self.expr(0, d + 1)?;
                self.need(")")?;
                self.make(a, "group", "", "", vec![n])?
            }
            "checked" | "unchecked" => {
                self.code("checked");
                let op = self.pop();
                self.need("(")?;
                let n = self.expr(0, d + 1)?;
                self.need(")")?;
                self.make(a, "group", &op, "", vec![n])?
            }
            "-" if self.token(1) == "2147483648" => {
                self.i += 2;
                self.make(a, "literal", "-2147483648", "int", vec![])?
            }
            "-" | "!" => {
                let op = self.pop();
                let n = self.expr(7, d + 1)?;
                self.make(a, "unary", &op, "", vec![n])?
            }
            "new" => {
                self.code("array");
                self.pop();
                if self.eat("System") {
                    self.need(".")?;
                    return Err(self.lib());
                }
                if !self.eat("int") {
                    return Err(self.err("E_UNSUPPORTED"));
                }
                self.need("[")?;
                let n = self.expr(0, d + 1)?;
                self.need("]")?;
                self.make(a, "new", "", "", vec![n])?
            }
            "true" | "false" | "null" => {
                let x = self.pop();
                if x == "null" {
                    self.code("null")
                }
                self.make(
                    a,
                    "literal",
                    &x,
                    if x == "null" { "null" } else { "bool" },
                    vec![],
                )?
            }
            w if w.starts_with('"') => {
                let x = self.pop();
                let v: String = serde_json::from_str(&x)
                    .map_err(|_| ("E_ESCAPE", self.ts[a].1, self.ts[a].2))?;
                self.make(a, "literal", &v, "string", vec![])?
            }
            w if w.starts_with(|c: char| c.is_ascii_digit()) => {
                let x = self.pop();
                if x.parse::<i32>().is_err() {
                    return Err(("E_INT_RANGE", self.ts[a].1, self.ts[a].2));
                }
                self.make(a, "literal", &x, "int", vec![])?
            }
            _ => {
                let full = self.w() == "System" && self.token(1) == ".";
                if full {
                    self.i += 2;
                    if self.w() != "Console" {
                        return Err(self.lib());
                    }
                }
                let name = if self.w() == "Console" && self.token(1) == "." {
                    if !self.using && !full {
                        return Err(self.err("E_NAME"));
                    }
                    self.i += 2;
                    if !matches!(self.w(), "ReadLine" | "WriteLine" | "Write") {
                        return Err(self.lib());
                    }
                    format!("Console.{}", self.pop())
                } else if self.w() == "int" && self.token(1) == "." {
                    self.i += 2;
                    if !self.eat("Parse") {
                        return Err(self.lib());
                    }
                    "int.Parse".into()
                } else {
                    self.ident()?
                };
                if name.contains('.') && self.w() != "(" {
                    return Err(self.err("E_UNSUPPORTED_LIBRARY"));
                }
                if self.eat("(") {
                    let mut args = vec![];
                    if !self.eat(")") {
                        loop {
                            args.push(self.expr(0, d + 1)?);
                            if !self.eat(",") {
                                break;
                            }
                        }
                        self.need(")")?
                    }
                    self.make(a, "call", &name, "", args)?
                } else {
                    self.make(a, "name", &name, "", vec![])?
                }
            }
        };
        loop {
            if self.eat("[") {
                self.code("array");
                let index = self.expr(0, d + 1)?;
                self.need("]")?;
                lhs = self.make(a, "index", "", "", vec![lhs, index])?;
                continue;
            }
            if self.eat(".") {
                self.code("array");
                if !self.eat("Length") {
                    return Err(self.lib());
                }
                lhs = self.make(a, "length", "", "", vec![lhs])?;
                continue;
            }
            if min == 0 && self.eat("?") {
                self.code("conditional");
                let yes = self.expr(0, d + 1)?;
                self.need(":")?;
                let no = self.expr(0, d + 1)?;
                lhs = self.make(a, "conditional", "", "", vec![lhs, yes, no])?;
                break;
            }
            let prec = match self.w() {
                "||" => 1,
                "&&" => 2,
                "==" | "!=" => 3,
                "<" | ">" | "<=" | ">=" => 4,
                "+" | "-" => 5,
                "*" | "/" | "%" => 6,
                _ => break,
            };
            if prec < min {
                break;
            }
            let op = self.pop();
            let rhs = self.expr(prec + 1, d + 1)?;
            lhs = self.make(a, "binary", &op, "", vec![lhs, rhs])?
        }
        Ok(lhs)
    }
}
pub fn parse(s: &str, fuel: &mut usize) -> R<Program> {
    tick(fuel, s.len()).map_err(|e| (e, 0, 0))?;
    let (ts, comment) = lex(s)?;
    tick(fuel, ts.len()).map_err(|e| (e, 0, 0))?;
    Parser {
        ts,
        i: 0,
        using: false,
        reason: if comment { "comment" } else { "" }.into(),
    }
    .program()
}
