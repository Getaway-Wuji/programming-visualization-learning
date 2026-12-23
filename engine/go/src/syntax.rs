use super::*;
use unicode_general_category::{GeneralCategory::*, get_general_category};
fn letter(c: char) -> bool {
    c == '_'
        || matches!(
            get_general_category(c),
            UppercaseLetter | LowercaseLetter | TitlecaseLetter | ModifierLetter | OtherLetter
        )
}
fn ident(s: &str) -> bool {
    s.starts_with(letter)
        && !matches!(
            s,
            "if" | "else"
                | "return"
                | "for"
                | "func"
                | "range"
                | "package"
                | "import"
                | "const"
                | "var"
        )
}
fn decode(s: &str) -> String {
    let mut it = s[1..s.len() - 1].chars();
    let mut t = String::new();
    while let Some(c) = it.next() {
        t.push(if c == '\\' {
            match it.next().unwrap() {
                'n' => '\n',
                't' => '\t',
                'r' => '\r',
                x => x,
            }
        } else {
            c
        })
    }
    t
}
#[derive(Clone, Copy)]
struct Token<'a>(&'a str, P);
fn lex<'a>(src: &'a str, m: &mut Meter) -> R<Vec<Token<'a>>> {
    let mut out: Vec<Token> = vec![];
    let (mut i, mut depth, mut semi) = (0, 0usize, false);
    while i <= src.len() {
        let a = i;
        let rest = &src[i..];
        if rest.starts_with("//") {
            i += rest.find('\n').unwrap_or(rest.len());
            continue;
        }
        let c = rest.chars().next().unwrap_or('\n');
        i += c.len_utf8();
        let s = if c == '\n' {
            if !semi {
                continue;
            }
            i = i.min(src.len());
            if i == src.len() && a == i {
                i += 1
            }
            ";"
        } else if matches!(c, ' ' | '\t' | '\r') {
            continue;
        } else if letter(c) {
            while let Some(d) = src[i..].chars().next() {
                if !letter(d) && get_general_category(d) != DecimalNumber {
                    break;
                }
                i += d.len_utf8()
            }
            &src[a..i]
        } else if c.is_ascii_digit() {
            while i < src.len() && src.as_bytes()[i].is_ascii_digit() {
                i += 1
            }
            if src[i..].starts_with('.') || c == '0' && i > a + 1 || src[i..].starts_with(letter) {
                while i < src.len()
                    && (src.as_bytes()[i].is_ascii_alphanumeric()
                        || matches!(src.as_bytes()[i], b'.' | b'_'))
                {
                    i += 1
                }
                return fail("E_UNSUPPORTED", (a, i));
            }
            &src[a..i]
        } else if c == '"' || c == '\'' {
            let mut esc = false;
            let mut closed = false;
            for d in src[i..].chars() {
                i += d.len_utf8();
                if d == '\n' || d == '\r' {
                    break;
                }
                if esc {
                    if d != c && !matches!(d, 'n' | 't' | 'r' | '\\') {
                        return fail("E_LEX", (a, i));
                    }
                    esc = false
                } else if d == '\\' {
                    esc = true
                } else if d == c {
                    closed = true;
                    break;
                }
            }
            if !closed || c == '\'' && decode(&src[a..i]).chars().count() != 1 {
                return fail("E_LEX", (a, i));
            }
            &src[a..i]
        } else {
            if let Some(op) = rest.get(..2).filter(|z| {
                matches!(
                    *z,
                    "++" | "--"
                        | "=="
                        | "!="
                        | ":="
                        | ">="
                        | "<="
                        | "&&"
                        | "||"
                        | "<<"
                        | ">>"
                        | "/*"
                        | "+="
                        | "-="
                        | "<-"
                )
            }) {
                i += 1;
                op
            } else if "(){}[];,+-*/%&!<>=:.|^~\u{60}".contains(c) {
                &src[a..i]
            } else {
                return fail("E_LEX", (a, i));
            }
        };
        let p = (a, i.min(src.len()));
        m.cost(1, p)?;
        if matches!(
            s,
            "go" | "chan"
                | "select"
                | "interface"
                | "map"
                | "defer"
                | "switch"
                | "case"
                | "default"
                | "type"
                | "struct"
                | "fallthrough"
                | "goto"
                | "break"
                | "continue"
                | "<<"
                | ">>"
                | "/*"
                | "+="
                | "-="
                | "<-"
                | "|"
                | "^"
                | "~"
                | "\u{60}"
        ) {
            return fail("E_UNSUPPORTED", p);
        }
        if matches!(s, "(" | "[" | "{") {
            depth += 1;
            bound(depth, 64, "E_DEPTH_LIMIT", p)?
        }
        if matches!(s, ")" | "]" | "}") {
            depth = depth.saturating_sub(1)
        }
        semi = ident(s)
            || s.starts_with(|d: char| d.is_ascii_digit() || d == '\'' || d == '"')
            || matches!(s, "return" | "++" | "--" | ")" | "]" | "}");
        bound(out.len() + 1, 8192, "E_TOKEN_LIMIT", p)?;
        out.push(Token(s, p))
    }
    out.push(Token("", (src.len(), src.len())));
    Ok(out)
}
pub type I = usize;
#[derive(Clone, Default)]
pub struct Node {
    pub tag: &'static str,
    pub s: String,
    pub p: P,
    pub at: P,
    pub k: Vec<I>,
    pub t: T,
    pub c: Option<V>,
    pub h: usize,
    pub parent: usize,
}
#[derive(Clone)]
pub struct Func {
    pub id: I,
    pub params: Vec<I>,
    pub ret: Vec<T>,
    pub body: I,
}
#[derive(Default)]
pub struct Tree {
    pub a: Vec<Node>,
    pub funcs: Map<String, Func>,
    pub order: Vec<String>,
    pub import: Option<P>,
    pub comments: bool,
}
impl std::ops::Index<I> for Tree {
    type Output = Node;
    fn index(&self, i: I) -> &Node {
        &self.a[i]
    }
}
struct Parser<'a> {
    v: Vec<Token<'a>>,
    i: usize,
    t: Tree,
    depth: usize,
}
impl<'a> Parser<'a> {
    fn cur(&self) -> &'a str {
        self.v[self.i].0
    }
    fn pos(&self) -> P {
        self.v[self.i].1
    }
    fn bump(&mut self) -> Token<'a> {
        let x = self.v[self.i];
        if !x.0.is_empty() {
            self.i += 1
        }
        x
    }
    fn eat(&mut self, s: &str) -> bool {
        if self.cur() == s {
            self.bump();
            true
        } else {
            false
        }
    }
    fn need(&mut self, s: &str) -> R<()> {
        if !self.eat(s) {
            if s == ")" && self.cur() == ";" && self.v[self.i + 1].0 == "}" {
                self.bump();
            }
            return fail("E_SYNTAX", self.pos());
        }
        Ok(())
    }
    fn name(&mut self) -> R<Token<'a>> {
        if !ident(self.cur()) {
            return fail("E_SYNTAX", self.pos());
        }
        Ok(self.bump())
    }
    fn put(&mut self, tag: &'static str, o: Token, start: usize, k: Vec<I>, t: T) -> R<I> {
        let h = if tag == "func" {
            0
        } else {
            k.iter().map(|&j| self.t[j].h).max().unwrap_or(0) + 1
        };
        bound(h, 64, "E_DEPTH_LIMIT", o.1)?;
        let id = self.t.a.len();
        for &j in &k {
            if j != 0 {
                self.t.a[j].parent = id
            }
        }
        self.t.a.push(Node {
            tag,
            s: o.0.into(),
            p: (start, self.v[self.i - 1].1.1),
            at: o.1,
            k,
            t,
            h,
            ..Default::default()
        });
        Ok(id)
    }
    fn ty(&mut self) -> R<T> {
        let o = self.bump();
        Ok(match o.0 {
            "int" => Int,
            "bool" => Bool,
            "byte" => Byte,
            "string" => Str,
            "rune" => Rune,
            "[" => {
                let t = if self.cur() == "]" {
                    Slice
                } else {
                    let n = self.bump();
                    if !n.0.starts_with(|c: char| c.is_ascii_digit()) {
                        return fail("E_SYNTAX", n.1);
                    }
                    let size = n.0.parse().unwrap_or(usize::MAX);
                    bound(size, 64, "E_ARRAY_LIMIT", n.1)?;
                    Arr(size)
                };
                self.need("]")?;
                if self.cur() != "int" {
                    return fail("E_UNSUPPORTED", self.pos());
                }
                self.bump();
                t
            }
            _ => return fail("E_UNSUPPORTED", o.1),
        })
    }
    fn list(&mut self, end: &str) -> R<Vec<I>> {
        let mut k = vec![];
        loop {
            if !end.is_empty() && self.cur() == end {
                break;
            }
            k.push(self.expr(1)?);
            if !self.eat(",") {
                break;
            }
        }
        Ok(k)
    }
    fn expr(&mut self, prec: u8) -> R<I> {
        self.depth += 1;
        bound(self.depth, 64, "E_DEPTH_LIMIT", self.pos())?;
        let o = self.bump();
        let a = o.1.0;
        let mut j = match o.0 {
            "(" => {
                let x = self.expr(1)?;
                self.need(")")?;
                self.put("paren", o, a, vec![x], Void)?
            }
            "!" | "+" | "-" | "&" => {
                let x = self.expr(6)?;
                self.put("unary", o, a, vec![x], Void)?
            }
            "[" => {
                self.i -= 1;
                let t = self.ty()?;
                if t == Slice {
                    return fail("E_UNSUPPORTED", o.1);
                }
                self.need("{")?;
                let k = self.list("}")?;
                self.need("}")?;
                self.put("array", o, a, k, t)?
            }
            "func" | "*" => return fail("E_UNSUPPORTED", o.1),
            s if ident(s) => {
                let mut tok = o;
                if self.eat(".") {
                    let method = self.name()?;
                    let x = match (s, method.0) {
                        ("fmt", "Scan") => "fmt.Scan",
                        ("fmt", "Println") => "fmt.Println",
                        ("fmt", "Printf") => "fmt.Printf",
                        _ => return fail("E_UNSUPPORTED", method.1),
                    };
                    tok = Token(x, (a, method.1.1))
                }
                if self.eat("(") {
                    let k = self.list(")")?;
                    self.need(")")?;
                    self.put("call", tok, a, k, Void)?
                } else {
                    self.put("name", tok, a, vec![], Void)?
                }
            }
            s if s.starts_with(|c: char| c.is_ascii_digit() || c == '"' || c == '\'') => {
                let (t, v) = if s.starts_with('"') {
                    (Str, S(Rc::new(decode(s).into_bytes())))
                } else if s.starts_with('\'') {
                    (Char, number(decode(s).chars().next().unwrap() as u32))
                } else {
                    bound(s.len(), 78, "E_CONST_LIMIT", o.1)?;
                    let n: Big = s.parse().unwrap();
                    bound(n.bits() as usize, 256, "E_CONST_LIMIT", o.1)?;
                    (Num, N(n))
                };
                let id = self.put("literal", o, a, vec![], t)?;
                self.t.a[id].c = Some(v);
                id
            }
            _ => return fail("E_SYNTAX", o.1),
        };
        loop {
            if self.cur() == "[" {
                let op = self.bump();
                let low = if self.cur() == ":" { 0 } else { self.expr(1)? };
                let mut k = vec![j, low];
                let mut tag = "index";
                if self.eat(":") {
                    tag = "slice";
                    k.push(if self.cur() == "]" { 0 } else { self.expr(1)? });
                    if self.cur() == ":" {
                        return fail("E_UNSUPPORTED", self.pos());
                    }
                }
                self.need("]")?;
                j = self.put(tag, op, a, k, Void)?;
                continue;
            }
            let n = match self.cur() {
                "||" => 1,
                "&&" => 2,
                "==" | "!=" | "<" | ">" | "<=" | ">=" => 3,
                "+" | "-" => 4,
                "*" | "/" | "%" => 5,
                _ => break,
            };
            if n < prec {
                break;
            }
            let op = self.bump();
            let x = self.expr(n + 1)?;
            j = self.put("binary", op, a, vec![j, x], Void)?
        }
        self.depth -= 1;
        Ok(j)
    }
    fn simple(&mut self, header: bool) -> R<I> {
        let a = self.pos().0;
        let mut k = self.list("")?;
        let o = self.v[self.i];
        match o.0 {
            "++" | "--" if k.len() == 1 => {
                self.bump();
                self.put("inc", o, a, k, Void)
            }
            "=" | ":=" => {
                self.bump();
                let n = k.len();
                if header && self.cur() == "range" {
                    let r = self.bump();
                    k.push(self.expr(1)?);
                    let id = self.put("range", o, a, k, Void)?;
                    self.t.a[id].at = r.1;
                    return Ok(id);
                }
                k.extend(self.list("")?);
                let id = self.put("assign", o, a, k, Void)?;
                self.t.a[id].t = Arr(n);
                Ok(id)
            }
            _ if k.len() == 1 => Ok(k[0]),
            _ => fail("E_SYNTAX", o.1),
        }
    }
    fn stmt(&mut self) -> R<I> {
        let o = self.v[self.i];
        let a = o.1.0;
        match o.0 {
            "{" => self.block(),
            "var" | "const" => {
                self.bump();
                let n = self.name()?;
                let id = self.put("name", n, n.1.0, vec![], Void)?;
                let t = if o.0 == "var" { self.ty()? } else { Void };
                let mut k = vec![id];
                if self.eat("=") {
                    k.push(self.expr(1)?)
                } else if t == Void {
                    return fail("E_SYNTAX", self.pos());
                }
                self.put("declare", o, a, k, t)
            }
            "return" => {
                self.bump();
                let k = if matches!(self.cur(), "}" | ";") {
                    vec![]
                } else {
                    self.list("")?
                };
                self.put("return", o, a, k, Void)
            }
            "if" => {
                self.bump();
                let mut k = vec![self.expr(1)?, self.block()?];
                if self.eat("else") {
                    if self.cur() == "if" {
                        self.depth += 1;
                        bound(self.depth, 64, "E_DEPTH_LIMIT", self.pos())?;
                        k.push(self.stmt()?);
                        self.depth -= 1
                    } else {
                        k.push(self.block()?)
                    }
                }
                self.put("if", o, a, k, Void)
            }
            "for" => {
                self.bump();
                let mut k = vec![0; 3];
                if self.cur() != "{" {
                    let x = if self.cur() == ";" {
                        0
                    } else {
                        self.simple(true)?
                    };
                    if self.eat(";") {
                        k[0] = x;
                        if self.cur() != ";" {
                            k[1] = self.expr(1)?
                        }
                        self.need(";")?;
                        if self.cur() != "{" {
                            k[2] = self.simple(false)?
                        }
                    } else if self.t[x].tag == "range" {
                        k[0] = x
                    } else {
                        k[1] = x
                    }
                }
                k.push(self.block()?);
                self.put("for", o, a, k, Void)
            }
            _ => self.simple(false),
        }
    }
    fn block(&mut self) -> R<I> {
        let o = self.v[self.i];
        self.need("{")?;
        let mut k = vec![];
        while self.cur() != "}" {
            if self.eat(";") {
                continue;
            }
            k.push(self.stmt()?);
            if self.cur() != "}" {
                self.need(";")?
            }
        }
        self.bump();
        self.put("block", o, o.1.0, k, Void)
    }
    fn program(mut self) -> R<Tree> {
        self.need("package")?;
        if !self.eat("main") {
            return fail("E_ENTRY", self.pos());
        }
        self.need(";")?;
        if self.eat("import") {
            let tok = self.bump();
            if tok.0 != "\"fmt\"" {
                return fail("E_IMPORT", tok.1);
            }
            self.t.import = Some((tok.1.0 + 1, tok.1.1 - 1));
            self.need(";")?
        }
        while !self.cur().is_empty() {
            let a = self.pos().0;
            self.need("func")?;
            let f = self.name()?;
            if self.t.funcs.contains_key(f.0)
                || f.0 == "_"
                || f.0 == "fmt" && self.t.import.is_some()
            {
                return fail("E_DUPLICATE", f.1);
            }
            if self.cur() == "[" {
                return fail("E_UNSUPPORTED", self.pos());
            }
            self.need("(")?;
            let mut params = vec![];
            while self.cur() != ")" {
                let n = self.name()?;
                let t = self.ty()?;
                params.push(self.put("param", n, n.1.0, vec![], t)?);
                if !self.eat(",") {
                    break;
                }
            }
            self.need(")")?;
            let mut ret = vec![];
            if self.eat("(") {
                ret.push(self.ty()?);
                if self.eat(",") {
                    ret.push(self.ty()?)
                }
                self.need(")")?
            } else if self.cur() != "{" {
                ret.push(self.ty()?)
            }
            if f.0 == "main" && (!ret.is_empty() || !params.is_empty()) {
                return fail("E_ENTRY", f.1);
            }
            let body = self.block()?;
            self.need(";")?;
            let mut k = params.clone();
            k.push(body);
            let id = self.put("func", f, a, k, Void)?;
            self.t.funcs.insert(
                f.0.into(),
                Func {
                    id,
                    params,
                    ret,
                    body,
                },
            );
            self.t.order.push(f.0.into())
        }
        if !self.t.funcs.contains_key("main") {
            return fail("E_ENTRY", self.pos());
        }
        Ok(self.t)
    }
}
pub fn parse(src: &str, m: &mut Meter) -> R<Tree> {
    if let Some(i) = src.find('\0') {
        return fail("E_LEX", (i, i + 1));
    }
    let v = lex(src, m)?;
    Parser {
        v,
        i: 0,
        t: Tree {
            a: vec![Node::default()],
            comments: src.contains("//"),
            ..Default::default()
        },
        depth: 0,
    }
    .program()
}
