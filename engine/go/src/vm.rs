use super::*;
use serde_json::value::RawValue;
#[derive(Serialize)]
struct Frame {
    id: usize,
    name: String,
    site: I,
    scopes: Vec<Vec<usize>>,
    loops: Vec<J>,
    pending: Vec<J>,
}
struct Slot {
    name: String,
    t: T,
    v: V,
    frame: usize,
}
// Track the source of values separately from their numeric equality. Each
// machine starts with empty evidence, including on repeated judge cases.
#[derive(Default, Clone, Copy, PartialEq, Eq)]
enum Source {
    #[default]
    Unknown,
    Input(usize),
    Swapped(usize, usize),
    Copy(usize, usize, usize),
    Shared(usize, usize),
}
#[derive(Default)]
struct Evidence {
    scans: usize,
    names: Map<usize, Source>,
    cells: Map<(usize, usize), Source>,
    last: Source,
    args: Vec<Source>,
    pair: Vec<Source>,
}
impl Evidence {
    fn copy(&mut self, a: usize, b: usize) {
        for j in 0..2 {
            let tag = self.cells.get(&(a, j)).copied().unwrap_or_default();
            self.cells.insert((b, j), tag);
        }
    }
}
struct Machine<'a> {
    g: &'a Tree,
    m: &'a mut Meter,
    frames: Vec<Frame>,
    slots: Map<usize, Slot>,
    arrays: Map<usize, Vec<i32>>,
    ids: [usize; 3],
    input: &'a [u8],
    cursor: usize,
    out: Vec<u8>,
    features: Set<String>,
    local: usize,
    depth: usize,
    prev: J,
    initial: J,
    steps: Vec<Box<RawValue>>,
    checkpoints: Vec<Box<RawValue>>,
    saved: bool,
    copies: Vec<(usize, usize)>,
    evidence: Evidence,
    updated: Set<usize>,
    recursion: Vec<bool>,
    guard: usize,
    held: Vec<V>,
    logic_seen: bool,
    logic_slots: Set<usize>,
    writes_read: bool,
    branches: usize,
    iter: usize,
    temporary: usize,
    access: Vec<(usize, usize)>,
}
enum Place {
    Blank,
    New(I),
    Slot(usize),
    Cell(usize, usize, bool),
}
fn key(v: &V) -> usize {
    match v {
        A(id) | Window(id, ..) => *id,
        _ => 0,
    }
}
fn shown(v: &V) -> J {
    match v {
        N(n) => {
            if let Some(i) = n.to_i32() {
                json!(i)
            } else {
                json!(n.to_string())
            }
        }
        B(b) => json!(b),
        S(b) => {
            json!({"bytes":**b,"hex":if std::str::from_utf8(b).is_err(){Some(format!("{:02x?}",b))}else{None}})
        }
        A(id) => json!({"object":id}),
        Window(id, offset, len, cap) => {
            json!({"backing":(*id!=0).then_some(id),"offset":offset,"len":len,"cap":cap})
        }
    }
}
fn raw(j: &J) -> Box<RawValue> {
    serde_json::value::to_raw_value(j).unwrap()
}
fn change(c: &str, k: &str, a: &J, b: &J) -> J {
    json!({"component":c,"key":k,"before":a,"after":b})
}
fn delta(a: &J, b: &J) -> Vec<J> {
    let mut d = Vec::new();
    for (c, v) in b.as_object().unwrap() {
        let old = &a[c];
        if old == v {
            continue;
        }
        if c == "bindings" || c == "objects" {
            for (k, x) in v.as_object().unwrap() {
                if old[k] != *x {
                    d.push(change(c, k, &old[k], x))
                }
            }
            for (k, x) in old.as_object().unwrap() {
                if v.get(k).is_none() {
                    d.push(change(c, k, x, &J::Null))
                }
            }
        } else {
            d.push(change(c, "", old, v))
        }
    }
    d
}
impl Machine<'_> {
    fn frame(&mut self) -> &mut Frame {
        self.frames.last_mut().unwrap()
    }
    fn mark(&mut self, k: &str) {
        self.features.insert(k.to_owned());
    }
    fn collect(&mut self) {
        let mut live = Set::new();
        for v in self.slots.values().map(|x| &x.v).chain(&self.held) {
            live.insert(key(v));
        }
        self.arrays.retain(|k, _| live.contains(k));
    }
    fn snapshot(&self, control: J) -> J {
        let mut slots = Map::new();
        for (id, x) in &self.slots {
            slots.insert(id,json!({"id":id,"name":x.name,"type":x.t.label(),"value":shown(&x.v),"frame":x.frame}));
        }
        let mut arr = Map::new();
        for (id, a) in &self.arrays {
            arr.insert(id, json!({"id":id,"kind":"int","length":a.len(),"data":a}));
        }
        json!({"control":control,"cursor":self.local,"frames":self.frames,"bindings":slots,"objects":arr,"inputBytes":self.input,"inputCursor":self.cursor,"nextIds":self.ids,"features":self.features})
    }
    fn full(&self) -> J {
        let mut j = self.prev.clone();
        j["outputBytes"] = json!(&self.out[..self.guard]);
        j
    }
    fn memory(&mut self, p: P) -> R<()> {
        let mut unique = Set::new();
        let mut n = self.temporary + self.arrays.values().map(|v| 4 * v.len()).sum::<usize>();
        for (t, v) in self
            .slots
            .values()
            .map(|x| (x.t, &x.v))
            .chain(self.held.iter().map(|v| (Void, v)))
        {
            n += match v {
                S(b) if !unique.insert(Rc::as_ptr(b)) => 8,
                N(_) if t == Byte => 1,
                _ => v.live(),
            }
        }
        bound(n, 1048576, "E_MEMORY_LIMIT", p)?;
        self.m.peak_live_bytes = self.m.peak_live_bytes.max(n);
        Ok(())
    }
    fn step(&mut self, i: I, kind: &str, detail: J) -> R<()> {
        let n = &self.g[i];
        let p = if n.tag == "for" { n.at } else { n.p };
        bound(self.m.steps + 1, 20000, "E_STEP_LIMIT", p)?;
        self.memory(p)?;
        let expanded: usize = self
            .slots
            .values()
            .map(|s| if let S(b) = &s.v { b.len() } else { 0 })
            .sum();
        self.m.cost(
            1 + self.slots.len()
                + expanded.div_ceil(32)
                + self.arrays.values().map(Vec::len).sum::<usize>(),
            p,
        )?;
        self.local += 1;
        let after = self.snapshot(json!({"nodeId":i,"phase":kind,"value":detail}));
        let mut changes = delta(&self.prev, &after);
        if self.out.len() > self.guard {
            changes.push(change(
                "outputBytes",
                &self.guard.to_string(),
                &J::Null,
                &json!(self.out[self.guard..]),
            ))
        }
        let step = raw(
            &json!({"index":self.local,"nodeId":i,"kind":kind,"range":range(self.g,i),"changes":changes}),
        );
        let mut bytes = step.get().len();
        let checkpoint = self.local.is_multiple_of(128);
        let cp = if checkpoint {
            let mut full = after.clone();
            full["outputBytes"] = json!(&self.out);
            Some(raw(&full))
        } else {
            None
        };
        let size = if let Some(ref j) = cp {
            bytes += j.get().len();
            j.get().len()
        } else {
            raw(&after).get().len() + self.out.len() * 4 + 20
        };
        // Leave room for the last checkpoint, terminal state and envelope before committing.
        bound(
            self.m.trace_bytes + bytes + size * 2 + self.m.reserve,
            16777216,
            "E_RESULT_LIMIT",
            p,
        )?;
        self.m.cost(bytes.div_ceil(32) + 1, p)?;
        self.m.trace_bytes += bytes;
        self.m.steps += 1;
        self.m.output_bytes += self.out.len() - self.guard;
        self.guard = self.out.len();
        self.prev = after;
        #[cfg(test)]
        super::tests::capture(|| self.full());
        if self.saved {
            self.steps.push(step);
            if let Some(cp) = cp {
                self.checkpoints.push(cp)
            }
        }
        Ok(())
    }
    fn alloc(&mut self, p: P) -> R<()> {
        bound(self.m.objects + 1, 4096, "E_OBJECT_LIMIT", p)?;
        self.m.objects += 1;
        Ok(())
    }
    fn array(&mut self, v: Vec<i32>, p: P) -> R<usize> {
        self.alloc(p)?;
        self.m.cost(v.len(), p)?;
        let id = self.ids[2];
        self.ids[2] += 1;
        self.arrays.insert(id, v);
        Ok(id)
    }
    fn copy(&mut self, v: V, p: P) -> R<V> {
        if let A(a) = v {
            let b = self.array(self.arrays[&a].clone(), p)?;
            self.copies.push((a, b));
            self.evidence.copy(a, b);
            Ok(A(b))
        } else {
            Ok(v)
        }
    }
    fn bind(&mut self, i: I, v: V) {
        let n = &self.g[i];
        if n.s == "_" {
            return;
        }
        let id = self.ids[1];
        self.ids[1] += 1;
        let frame = self.frame();
        frame.scopes.last_mut().unwrap().push(id);
        let frame = frame.id;
        self.slots.insert(
            id,
            Slot {
                name: n.s.clone(),
                t: n.t,
                v,
                frame,
            },
        );
    }
    fn lookup(&self, s: &str) -> usize {
        *self
            .frames
            .last()
            .unwrap()
            .scopes
            .iter()
            .rev()
            .flatten()
            .find(|id| self.slots[id].name == s)
            .unwrap()
    }
    fn leave(&mut self) {
        for id in self.frame().scopes.pop().unwrap() {
            self.slots.remove(&id);
        }
        self.collect()
    }
    fn run_func(&mut self, site: I, f: &Func, args: Vec<V>) -> R<Vec<V>> {
        let p = self.g[site].p;
        bound(self.frames.len() + 1, 32, "E_STACK_LIMIT", p)?;
        let name = self.g[f.id].s.clone();
        let recursive = self.frames.iter().any(|x| x.name == name);
        if recursive {
            self.mark("recursive")
        }
        self.recursion.push(false);
        if self.recursion.len() > 1 {
            let k = self.recursion.len() - 2;
            self.recursion[k] = true
        }
        let id = self.ids[0];
        self.ids[0] += 1;
        self.frames.push(Frame {
            id,
            name,
            site,
            scopes: vec![vec![]],
            loops: vec![],
            pending: vec![],
        });
        self.m.max_frames = self.m.max_frames.max(self.frames.len());
        for (&a, v) in f.params.iter().zip(args) {
            self.bind(a, v)
        }
        self.step(site, "call", json!(f.id))?;
        let ret = self.body(f.body)?.unwrap_or_default();
        if recursive && !self.recursion.last().unwrap() {
            self.mark("baseReturn")
        }
        self.recursion.pop();
        let show: Vec<_> = ret.iter().map(shown).collect();
        self.step(f.body, "return", json!(show))?;
        let start = self.held.len();
        self.held.extend(ret.clone());
        self.leave();
        self.frames.pop();
        self.step(site, "resume", json!(show))?;
        self.held.truncate(start);
        Ok(ret)
    }
    fn view(&self, x: &V) -> (usize, usize, usize, usize) {
        match x {
            A(id) => (*id, 0, self.arrays[id].len(), self.arrays[id].len()),
            Window(a, b, c, d) => (*a, *b, *c, *d),
            S(b) => (0, 0, b.len(), b.len()),
            _ => unreachable!(),
        }
    }
    fn at(&mut self, i: I, x: &V) -> R<(usize, usize)> {
        let n = &self.g[i];
        let (a, b, l, _) = self.view(x);
        let j = self.value(n.k[1])?.index();
        if j >= l {
            return fail("E_BOUNDS", n.p);
        }
        Ok((a, b + j))
    }
    fn values(&mut self, k: &[I], copy: bool) -> R<Vec<V>> {
        let mut vals = vec![];
        let mut sources = vec![];
        let h = self.held.len();
        for &j in k {
            let items = self.eval(j)?;
            for v in items {
                let v = if copy { self.copy(v, self.g[j].p)? } else { v };
                self.held.push(v.clone());
                sources.push(self.evidence.last);
                vals.push(v)
            }
        }
        self.held.truncate(h);
        self.evidence.args = sources;
        Ok(vals)
    }
    fn value(&mut self, i: I) -> R<V> {
        Ok(self.eval(i)?.remove(0))
    }
    fn eval(&mut self, i: I) -> R<Vec<V>> {
        let p = self.g[i].p;
        self.m.cost(1, p)?;
        self.depth += 1;
        bound(self.depth, 256, "E_EVAL_LIMIT", p)?;
        self.m.max_depth = self.m.max_depth.max(self.depth);
        self.evidence.last = Source::Unknown;
        let res = self.inner(i)?;
        if !matches!(self.g[i].tag, "name" | "paren" | "index") {
            self.evidence.last = Source::Unknown;
        }
        self.depth -= 1;
        let h = self.held.len();
        self.held.extend(res.clone());
        self.memory(p)?;
        self.held.truncate(h);
        Ok(res)
    }
    fn inner(&mut self, i: I) -> R<Vec<V>> {
        let n = &self.g[i];
        let k = &n.k;
        let s = n.s.as_str();
        let p = n.p;
        let v = match n.tag {
            "literal" => {
                if n.t == Str {
                    self.alloc(p)?
                }
                n.c.clone().unwrap()
            }
            "name" => {
                if let Some(c) = &n.c {
                    c.clone()
                } else {
                    let id = self.lookup(s);
                    self.evidence.last = self.evidence.names.get(&id).copied().unwrap_or_default();
                    if self.logic_slots.contains(&id) {
                        self.logic_seen = true
                    }
                    if self.updated.contains(&id) {
                        self.writes_read = true
                    }
                    self.slots[&id].v.clone()
                }
            }
            "paren" => return self.eval(k[0]),
            "array" => {
                let Arr(l) = n.t else { unreachable!() };
                let mut a = vec![0; l];
                let mut sources = vec![];
                for (j, &x) in k.iter().enumerate() {
                    a[j] = self.value(x)?.val();
                    sources.push(self.evidence.last);
                }
                let id = self.array(a, p)?;
                for (j, src) in sources.into_iter().take(2).enumerate() {
                    self.evidence.cells.insert((id, j), src);
                }
                A(id)
            }
            "unary" => {
                let x = self.value(k[0])?;
                op(n, number(0), x, n.t, n.c.is_some())?
            }
            "binary" => {
                let x = self.value(k[0])?;
                if s == "&&" || s == "||" {
                    self.logic_seen = true;
                    if x == B(s == "||") {
                        self.step(i, "shortCircuit", shown(&x))?;
                        return Ok(vec![x]);
                    }
                }
                if s == "/" {
                    self.mark("divide")
                }
                self.held.push(x.clone());
                let y = self.value(k[1])?;
                if matches!(x, S(_)) && n.t != Str {
                    self.m.cost(x.live().min(y.live()), p)?
                }
                if n.t == Str {
                    self.alloc(p)?;
                    self.m.cost(x.live() + y.live(), p)?;
                    let h = self.held.len();
                    self.held.push(y.clone());
                    self.temporary += x.live() + y.live() - 8;
                    self.memory(p)?;
                    self.temporary -= x.live() + y.live() - 8;
                    self.held.truncate(h)
                }
                self.held.pop();
                op(n, x, y, n.t, n.c.is_some())?
            }
            "index" => {
                let x = self.value(k[0])?;
                self.held.push(x.clone());
                let (a, b) = self.at(i, &x)?;
                self.held.pop();
                if let S(t) = x {
                    self.mark("stringIndex");
                    number(t[b])
                } else {
                    self.evidence.last = self
                        .evidence
                        .cells
                        .get(&(a, b))
                        .copied()
                        .unwrap_or_default();
                    self.access.push((a, b));
                    number(self.arrays[&a][b])
                }
            }
            "slice" => {
                let x = self.value(k[0])?;
                self.held.push(x.clone());
                let (a, b, l, c) = self.view(&x);
                let low = if k[1] == 0 {
                    0
                } else {
                    self.value(k[1])?.index()
                };
                let high = if k[2] == 0 {
                    l
                } else {
                    self.value(k[2])?.index()
                };
                self.held.pop();
                if low > high || high > c {
                    return fail("E_SLICE", p);
                }
                if let S(t) = x {
                    self.alloc(p)?;
                    self.m.cost(high - low, p)?;
                    S(Rc::new(t[low..high].to_vec()))
                } else {
                    self.mark("slice");
                    Window(a, b + low, high - low, c - low)
                }
            }
            "call" => {
                if s == "fmt.Scan" {
                    self.scan(i)?;
                    return Ok(vec![]);
                }
                let func = self.g.funcs.get(s);
                let read = self.writes_read;
                let logic = self.logic_seen;
                if s.starts_with("fmt.") {
                    self.logic_seen = false;
                    self.writes_read = false
                }
                let args = self.values(k, func.is_some())?;
                if let Some(f) = func {
                    if args.len() == 2 && k.len() == 1 {
                        self.mark("spread")
                    }
                    return self.run_func(i, f, args);
                }
                if s.starts_with("fmt.") {
                    if self.writes_read {
                        self.mark("updatedOutput")
                    }
                    if self.logic_seen {
                        self.mark("logic")
                    }
                    self.logic_seen |= logic;
                    self.writes_read |= read;
                    self.print(i, args)?;
                    return Ok(vec![]);
                }
                match s {
                    "len" | "cap" => {
                        let (_, _, l, c) = self.view(&args[0]);
                        self.mark(s);
                        number(if s == "len" { l } else { c })
                    }
                    "append" => {
                        let (a, b, l, c) = self.view(&args[0]);
                        bound(l + 1, 64, "E_ARRAY_LIMIT", p)?;
                        if l < c {
                            self.evidence.cells.remove(&(a, b + l));
                            self.arrays.get_mut(&a).unwrap()[b + l] = args[1].val();
                            Window(a, b, l + 1, c)
                        } else {
                            let mut v = if a == 0 {
                                vec![]
                            } else {
                                self.arrays[&a][b..b + l].to_vec()
                            };
                            v.push(args[1].val());
                            Window(self.array(v, p)?, 0, l + 1, l + 1)
                        }
                    }
                    _ => {
                        if n.t == Rune {
                            self.mark("rune")
                        }
                        cast(args[0].clone(), n.t, n.c.is_some(), p)?
                    }
                }
            }
            _ => unreachable!(),
        };
        Ok(vec![v])
    }
    fn scan(&mut self, i: I) -> R<()> {
        let n = &self.g[i];
        let p = n.at;
        let mut b = self.cursor;
        while self.input.get(b).is_some_and(space) {
            b += 1
        }
        if b == self.input.len() {
            return fail("E_INPUT_EOF", p);
        }
        let a = b;
        while b < self.input.len() && !space(&self.input[b]) {
            b += 1
        }
        let tok = std::str::from_utf8(&self.input[a..b]).unwrap();
        let d = tok.strip_prefix(['+', '-']).unwrap_or(tok);
        if d.is_empty()
            || d.len() > 1 && d.starts_with('0')
            || !d.bytes().all(|x| x.is_ascii_digit())
        {
            return fail("E_INPUT_TOKEN", p);
        }
        let x = tok.parse::<i32>().map_err(|_| Fault("E_INPUT_RANGE", p))?;
        let j = self.g[n.k[0]].k[0];
        let id = self.lookup(&self.g[j].s);
        self.cursor = b;
        self.slots.get_mut(&id).unwrap().v = number(x);
        self.evidence.scans += 1;
        self.evidence
            .names
            .insert(id, Source::Input(self.evidence.scans));
        self.mark("scan");
        self.step(i, "read", json!(id))
    }
    fn print(&mut self, i: I, args: Vec<V>) -> R<()> {
        let n = &self.g[i];
        let mut buf = vec![];
        if n.s == "fmt.Println" {
            for (j, x) in args.iter().enumerate() {
                if j != 0 {
                    buf.push(b' ')
                }
                match x {
                    N(x) => buf.extend(x.to_string().bytes()),
                    B(x) => buf.extend(x.to_string().bytes()),
                    S(x) => buf.extend_from_slice(x),
                    _ => unreachable!(),
                }
                bound(
                    self.m.output_bytes + buf.len(),
                    16384,
                    "E_OUTPUT_LIMIT",
                    n.at,
                )?
            }
            buf.push(b'\n')
        } else {
            let S(f) = &args[0] else { unreachable!() };
            let mut arg = 1;
            let mut it = f.iter();
            while let Some(&b) = it.next() {
                if b != b'%' {
                    buf.push(b)
                } else {
                    match it.next().unwrap() {
                        b'%' => buf.push(b'%'),
                        b'd' => {
                            self.mark("decimal");
                            buf.extend(args[arg].val().to_string().bytes());
                            arg += 1
                        }
                        _ => {
                            self.mark("character");
                            buf.extend(
                                char::from_u32(args[arg].val() as u32)
                                    .unwrap_or('\u{fffd}')
                                    .to_string()
                                    .bytes(),
                            );
                            arg += 1
                        }
                    }
                }
            }
        }
        bound(
            self.m.output_bytes + buf.len(),
            16384,
            "E_OUTPUT_LIMIT",
            n.at,
        )?;
        if std::str::from_utf8(&buf).is_err() {
            return fail("E_OUTPUT_UTF8", n.at);
        }
        self.m.cost(buf.len(), n.at)?;
        let skip = usize::from(n.s == "fmt.Printf");
        if self.evidence.pair.len() < 3 {
            self.evidence
                .pair
                .extend(self.evidence.args.iter().skip(skip).copied());
            match self.evidence.pair.as_slice() {
                [Source::Swapped(2, a), Source::Swapped(1, b)] if a == b => self.mark("swap"),
                [Source::Shared(a, write), Source::Copy(origin, _, copy)]
                    if origin == a && copy < write =>
                {
                    self.mark("copyAndView")
                }
                _ => (),
            }
        }
        self.out.extend(buf);
        self.step(i, "output", J::Null)
    }

    fn place(&mut self, i: I, new: bool) -> R<Place> {
        let n = &self.g[i];
        if n.s == "_" {
            return Ok(Place::Blank);
        }
        if n.tag == "index" {
            let x = self.value(n.k[0])?;
            self.held.push(x.clone());
            let (a, b) = self.at(i, &x)?;
            self.held.pop();
            self.held.push(x);
            return Ok(Place::Cell(a, b, self.g[n.k[0]].t == Slice));
        }
        if new
            && !self
                .frames
                .last()
                .unwrap()
                .scopes
                .last()
                .unwrap()
                .iter()
                .any(|j| self.slots[j].name == n.s)
        {
            return Ok(Place::New(i));
        }
        Ok(Place::Slot(self.lookup(&n.s)))
    }
    fn write(&mut self, target: Place, v: V, source: Source) {
        match target {
            Place::Blank => (),
            Place::New(i) => self.bind(i, v),
            Place::Slot(id) => {
                if self.features.contains("scan") {
                    self.updated.insert(id);
                }
                let slot = self.slots.get_mut(&id).unwrap();
                if let (A(a), A(b)) = (&slot.v, &v) {
                    let data = self.arrays[b].clone();
                    self.arrays.insert(*a, data);
                    self.evidence.copy(*b, *a);
                    self.copies.retain(|(old, new)| *new != *a || *old == *a);
                    if let Some(&(origin, _)) = self.copies.iter().rev().find(|(_, id)| id == b)
                        && origin != *a
                    {
                        self.copies.push((origin, *a))
                    }
                } else {
                    slot.v = v
                }
            }
            Place::Cell(a, b, view) => {
                self.arrays.get_mut(&a).unwrap()[b] = v.val();
                let tag = match (b, view, source) {
                    (0, true, Source::Input(4)) => Source::Shared(a, self.local),
                    (0, _, Source::Input(3))
                        if self.evidence.cells.get(&(a, 0)) == Some(&Source::Input(1))
                            && self.evidence.cells.get(&(a, 1)) == Some(&Source::Input(2)) =>
                    {
                        self.copies
                            .iter()
                            .rev()
                            .find(|(_, id)| *id == a)
                            .map_or(Source::Unknown, |(origin, _)| {
                                Source::Copy(*origin, a, self.local)
                            })
                    }
                    _ => source,
                };
                if b < 2 {
                    self.evidence.cells.insert((a, b), tag);
                }
            }
        }
    }
    fn assign(&mut self, i: I) -> R<()> {
        let n = &self.g[i];
        let k = &n.k;
        let h = self.held.len();
        let count = if let Arr(l) = n.t
            && n.tag == "assign"
        {
            l
        } else {
            1
        };
        let mut targets = vec![];
        let outer_logic = self.logic_seen;
        self.logic_seen = false;
        for &j in &k[..count] {
            targets.push(self.place(j, n.tag == "declare" || n.s == ":=")?)
        }
        let mut sources = vec![];
        let vals = if n.tag == "inc" {
            let v = match targets[0] {
                Place::Cell(a, b, _) => number(self.arrays[&a][b]),
                Place::Slot(j) => self.slots[&j].v.clone(),
                _ => unreachable!(),
            };
            vec![cast(
                N(v.num() + if n.s == "++" { 1 } else { -1 }),
                self.g[k[0]].t,
                false,
                n.p,
            )?]
        } else if k.len() == count {
            vec![match n.t {
                Bool => B(false),
                Str => S(Rc::new(vec![])),
                Slice => Window(0, 0, 0, 0),
                Arr(l) => A(self.array(vec![0; l], n.p)?),
                _ => number(0),
            }]
        } else {
            let mut vs = vec![];
            for &j in &k[count..] {
                for v in self.eval(j)? {
                    let v = if matches!(self.g[j].tag, "name" | "paren") {
                        self.copy(v, n.p)?
                    } else {
                        v
                    };
                    self.held.push(v.clone());
                    self.memory(n.p)?;
                    sources.push(self.evidence.last);
                    vs.push(v)
                }
            }
            vs
        };
        if n.s == "="
            && k.len() == 4
            && let [Place::Slot(a), Place::Slot(b)] = targets.as_slice()
            && a != b
        {
            let binding = |mut i: I| {
                while self.g[i].tag == "paren" {
                    i = self.g[i].k[0];
                }
                (self.g[i].tag == "name" && self.g[i].c.is_none())
                    .then(|| self.lookup(&self.g[i].s))
            };
            if binding(k[2]) == Some(*b) && binding(k[3]) == Some(*a) {
                for src in &mut sources {
                    if let Source::Input(index) = *src {
                        *src = Source::Swapped(index, self.local);
                    } else {
                        *src = Source::Unknown;
                    }
                }
            }
        }
        if n.s == "="
            && self.iter > 0
            && self.g[k[count]].s == "+"
            && self.g[k[count]].k.len() == 2
            && self.g[k[count]]
                .k
                .iter()
                .any(|&a| self.g[a].s == self.g[k[0]].s)
            && self.g[k[count]].t.numeric()
        {
            self.mark("accumulate")
        }
        let append = k.len() > count && self.g[k[count]].s == "append";
        if !append && count > 1 {
            self.frame().pending = vals.iter().map(shown).collect();
            self.step(i, "evaluate", J::Null)?;
            self.frame().pending.clear()
        }
        for (j, (a, b)) in targets.into_iter().zip(vals).enumerate() {
            let src = sources.get(j).copied().unwrap_or_default();
            let logical = self.logic_seen && matches!(b, B(_));
            let slot = match a {
                Place::New(_) => Some(self.ids[1]),
                Place::Slot(id) => Some(id),
                _ => None,
            };
            self.write(a, b, src);
            if let Some(id) = slot {
                self.evidence.names.insert(id, src);
                if logical {
                    self.logic_slots.insert(id);
                } else {
                    self.logic_slots.remove(&id);
                }
            }
        }
        self.logic_seen = outer_logic;
        self.held.truncate(h);
        self.collect();
        self.step(
            i,
            if append {
                "append"
            } else if n.s == ":=" || n.tag == "declare" {
                "bind"
            } else {
                "write"
            },
            J::Null,
        )
    }
    fn body(&mut self, i: I) -> R<Option<Vec<V>>> {
        for &j in &self.g[i].k {
            if let Some(v) = self.stmt(j)? {
                return Ok(Some(v));
            }
        }
        Ok(None)
    }
    fn stmt(&mut self, i: I) -> R<Option<Vec<V>>> {
        let n = &self.g[i];
        let k = &n.k;
        self.m.cost(1, n.p)?;
        match n.tag {
            "block" => {
                self.frame().scopes.push(vec![]);
                self.step(i, "enter", J::Null)?;
                let v = self.body(i)?;
                let h = self.held.len();
                if let Some(x) = &v {
                    self.held.extend(x.clone())
                }
                self.leave();
                self.step(i, "leave", J::Null)?;
                self.held.truncate(h);
                return Ok(v);
            }
            "assign" | "declare" | "inc" => self.assign(i)?,
            "call" => {
                self.eval(i)?;
            }
            "return" => {
                let v = self.values(k, true)?;
                let values = v.iter().map(shown).collect::<Vec<_>>();
                self.frame().pending = values;
                self.step(i, "returnValues", J::Null)?;
                return Ok(Some(v));
            }
            "if" => {
                let b = self.value(k[0])? == B(true);
                self.mark(if b { "ifTrue" } else { "ifFalse" });
                self.mark("branch");
                self.branches += 1;
                self.step(i, "select", json!(b))?;
                if b {
                    return self.stmt(k[1]);
                } else if k.len() == 3 {
                    return self.stmt(k[2]);
                }
            }
            "for" => return self.cycle(i),
            _ => unreachable!(),
        }
        Ok(None)
    }
    fn cycle(&mut self, i: I) -> R<Option<Vec<V>>> {
        let n = &self.g[i];
        let k = &n.k;
        let a = &self.g[k[0]];
        let h = self.held.len();
        self.frame().scopes.push(vec![]);
        self.frame().loops.push(json!([i, 0]));
        let mut win = None;
        if a.tag == "range" {
            let j = *a.k.last().unwrap();
            let x = self.value(j)?;
            let v = if a.k.len() == 3 {
                self.copy(x, a.p)?
            } else {
                x
            };
            win = Some(self.view(&v));
            self.held.push(v);
            self.mark("range")
        } else if k[0] != 0 {
            self.assign(k[0])?
        }
        let mut round = 0;
        let mut ans = None;
        let mut touched = 0;
        let mut seen = Set::new();
        loop {
            let go = if let Some((_, _, l, _)) = win {
                round < l
            } else {
                k[1] == 0 || self.value(k[1])? == B(true)
            };
            self.mark("loop");
            *self.frame().loops.last_mut().unwrap() = json!([i, round]);
            self.step(i, "test", json!(go))?;
            if !go {
                break;
            }
            if let Some((id, b, _, _)) = win {
                if a.s == ":=" {
                    self.leave();
                    self.frame().scopes.push(vec![])
                }
                for (pos, &j) in a.k[..a.k.len() - 1].iter().enumerate() {
                    let target = self.place(j, a.s == ":=")?;
                    let v = if pos == 0 {
                        number(round)
                    } else {
                        number(self.arrays[&id][b + round])
                    };
                    self.write(target, v, Source::Unknown)
                }
                self.step(k[0], "iteration", json!(round))?
            }
            let old = self.branches;
            let before = self.access.len();
            self.iter += 1;
            if !self.g[k[3]].k.is_empty() {
                ans = self.stmt(k[3])?
            }
            self.iter -= 1;
            if ans.is_some() {
                break;
            }
            if self.branches > old {
                touched += 1
            }
            for &x in &self.access[before..] {
                seen.insert(x);
            }
            if win.is_none() && a.s == ":=" {
                let j = a.k[0];
                let v = self.slots[&self.lookup(&self.g[j].s)].v.clone();
                self.leave();
                self.frame().scopes.push(vec![]);
                self.bind(j, v);
                self.step(k[0], "iteration", json!(round + 1))?
            }
            if k[2] != 0 {
                self.assign(k[2])?
            }
            round += 1;
        }
        if self.frames.len() > 1
            && round == 3
            && touched == 3
            && (win.is_some_and(|v| v.2 == 3 && a.k.len() == 3)
                || seen
                    .iter()
                    .any(|&(id, b)| seen.contains(&(id, b + 1)) && seen.contains(&(id, b + 2))))
        {
            self.mark("threeInFunction")
        }
        self.frame().loops.pop();
        self.held.truncate(h);
        if let Some(v) = &ans {
            self.held.extend(v.clone())
        }
        self.leave();
        self.step(i, "leaveLoop", J::Null)?;
        self.held.truncate(h);
        Ok(ans)
    }
}
#[derive(Serialize)]
pub struct Replay {
    initial: J,
    steps: Vec<Box<RawValue>>,
    checkpoints: Vec<Box<RawValue>>,
    terminal: J,
}
pub struct Outcome {
    pub fault: Option<Fault>,
    pub replay: Option<Replay>,
    pub output: String,
    pub cursor: usize,
    pub features: Set<String>,
}
pub fn run(g: &Tree, m: &mut Meter, input: &str, saved: bool) -> Outcome {
    let main = &g.funcs["main"];
    let site = main.id;
    let mut a = Machine {
        g,
        m,
        input: input.as_bytes(),
        saved,
        ids: [1; 3],
        frames: vec![],
        slots: Map::new(),
        arrays: Map::new(),
        cursor: 0,
        out: vec![],
        features: Set::new(),
        local: 0,
        depth: 0,
        prev: J::Null,
        initial: J::Null,
        steps: vec![],
        checkpoints: vec![],
        copies: vec![],
        evidence: Evidence::default(),
        updated: Set::new(),
        recursion: vec![],
        guard: 0,
        held: vec![],
        logic_seen: false,
        logic_slots: Set::new(),
        writes_read: false,
        branches: 0,
        iter: 0,
        temporary: 0,
        access: vec![],
    };
    a.prev = a.snapshot(J::Null);
    a.initial = a.full();
    #[cfg(test)]
    super::tests::capture(|| a.full());
    let mut fault =
        a.m.cost(input.len(), g[site].p)
            .and_then(|_| a.run_func(site, main, vec![]))
            .and_then(|_| a.step(site, "done", J::Null))
            .err();
    if let Some(Fault(code, p)) = fault
        && !limited(code)
    {
        let i = nearest(g, p);
        // A failed expression may have touched temporary slots. Termination starts from the committed state.
        let mut end = a.prev.clone();
        end["control"] = json!({"nodeId":i,"phase":"error","value":code});
        end["cursor"] = json!(a.local + 1);
        let step = raw(
            &json!({"index":a.local+1,"nodeId":i,"kind":"error","range":range(g,i),"changes":delta(&a.prev,&end)}),
        );
        let bytes = step.get().len();
        if let Err(e) = bound(a.m.steps + 1, 20000, "E_STEP_LIMIT", p)
            .and_then(|_| a.m.cost(bytes.div_ceil(32), p))
        {
            fault = Some(e)
        } else {
            a.local += 1;
            a.m.steps += 1;
            a.m.trace_bytes += bytes;
            a.prev = end;
            #[cfg(test)]
            super::tests::capture(|| a.full());
            if saved {
                a.steps.push(step)
            }
        }
    }
    let terminal = a.full();
    if terminal["cursor"] != 0
        && (!terminal["cursor"].as_u64().unwrap().is_multiple_of(128)
            || saved && a.checkpoints.len() * 128 != terminal["cursor"].as_u64().unwrap() as usize)
    {
        let cp = raw(&terminal);
        a.m.trace_bytes += cp.get().len();
        if let Err(e) = a.m.cost(cp.get().len().div_ceil(32), g[site].p)
            && fault.is_none()
        {
            fault = Some(e)
        }
        if saved {
            a.checkpoints.push(cp)
        }
    }
    let cursor = terminal["inputCursor"].as_u64().unwrap() as usize;
    let features = serde_json::from_value(terminal["features"].clone()).unwrap();
    Outcome {
        fault,
        cursor,
        features,
        output: String::from_utf8(a.out[..a.guard].to_vec()).unwrap(),
        replay: saved.then_some(Replay {
            initial: a.initial,
            steps: a.steps,
            checkpoints: a.checkpoints,
            terminal,
        }),
    }
}
