use super::*;
use serde_json::value::RawValue;
pub const TRACE: usize = 8388608;
pub const RESULT: usize = 16777216;
pub const LIVE: usize = 1048576;
pub const RESERVE: usize = 65536;
#[derive(Default)]
pub struct Totals {
    pub steps: usize,
    pub output: usize,
    pub objects: usize,
    pub peak: usize,
    pub bytes: usize,
}
pub type State = BTreeMap<String, J>;
pub fn initial() -> State {
    BTreeMap::from([
        ("next".into(), json!(1)),
        ("pc".into(), J::Null),
        ("inputCursor".into(), json!(0)),
        ("stdout".into(), json!("")),
        ("status".into(), json!("running")),
        ("diagnostic".into(), J::Null),
    ])
}
pub fn cap(n: usize, limit: usize, code: Code) -> R<()> {
    if n > limit {
        Err(Fault(code, 0, 0, 0))
    } else {
        Ok(())
    }
}
#[derive(Default)]
pub struct Tape {
    pub state: State,
    before: BTreeMap<String, Option<J>>,
    pub events: BTreeSet<Code>,
    pub count: usize,
    pub steps: String,
    pub points: String,
    pub retain: bool,
    pub bytes: usize,
    pub live: usize,
    pub allocated: usize,
    pub peak: usize,
}
impl Tape {
    pub fn start(retain: bool) -> Self {
        let state = initial();
        let bytes = serde_json::to_vec(
            &json!({"initial":state,"steps":[],"checkpoints":[],"terminal":null}),
        )
        .unwrap()
        .len()
            - 4;
        Self {
            state,
            retain,
            bytes,
            ..Default::default()
        }
    }
    pub fn set(&mut self, key: &str, v: J) {
        self.before
            .entry(key.to_owned())
            .or_insert_with(|| self.state.get(key).cloned());
        self.state.insert(key.to_owned(), v);
    }
    pub fn del(&mut self, key: &str) {
        let old = self.state.remove(key);
        self.before.entry(key.to_owned()).or_insert(old);
    }
    pub fn rollback(&mut self) {
        for (k, v) in std::mem::take(&mut self.before) {
            if let Some(x) = v {
                self.state.insert(k, x);
            } else {
                self.state.remove(&k);
            }
        }
    }
    pub fn next(&mut self) -> usize {
        let id = num(&self.state["next"]);
        self.set("next", json!(id + 1));
        id
    }
    pub fn collect(&mut self) {
        let refs: BTreeSet<_> = self
            .state
            .values()
            .filter_map(|v| v.get("value").and_then(|x| x.get("ref")).map(num))
            .collect();
        let dead: Vec<_> = self
            .state
            .range("o".to_string().."p".to_string())
            .filter_map(|(k, v)| (!refs.contains(&num(&v["id"]))).then_some(k.clone()))
            .collect();
        for key in dead {
            self.live -= num(&self.state[&key]["bytes"]);
            self.del(&key)
        }
    }
    pub fn commit(
        &mut self,
        m: &mut budget::Meter,
        total: &mut Totals,
        i: Id,
        event: Code,
        skip: Vec<Id>,
    ) -> R<()> {
        self.set("pc", json!(i));
        let next = self.count + 1;
        cap(total.steps + 1, 20000, "E_STEP_LIMIT")?;
        cap(total.objects + self.allocated, 4096, "E_OBJECT_LIMIT")?;
        cap(self.live, LIVE, "E_MEMORY_LIMIT")?;
        let changes=self.before.iter().filter_map(|(k,old)|{
 let new=self.state.get(k);
 if old.as_ref()==new{return None}
 // Empty tuple means absent. [null] is a present null.
 Some(json!({"path":k,"before":old.iter().collect::<Vec<_>>(),"after":new.into_iter().collect::<Vec<_>>() }))
 }).collect::<Vec<_>>();
        let step = serde_json::to_string(
            &json!({"index":next,"nodeId":i,"event":event,"skipped":skip,"changes":changes}),
        )
        .unwrap();
        let point = if next.is_multiple_of(128) {
            serde_json::to_string(&json!({"cursor":next,"state":self.state})).unwrap()
        } else {
            String::new()
        };
        let delta = step.len()
            + usize::from(next > 1)
            + point.len()
            + usize::from(next.is_multiple_of(128) && next > 128);
        cap(
            (total.bytes + if next == 1 { self.bytes } else { 0 }).max(self.bytes)
                + delta
                + RESERVE,
            TRACE,
            "E_RESULT_LIMIT",
        )?;
        fuel(m, 1 + delta.div_ceil(64))?;
        m.check_commit().map_err(control)?;
        total.steps += 1;
        total.objects += self.allocated;
        self.allocated = 0;
        self.peak = self.peak.max(self.live);
        total.peak = total.peak.max(self.live);
        total.bytes += delta + if next == 1 { self.bytes } else { 0 };
        self.bytes += delta;
        if self.retain {
            if next > 1 {
                self.steps.push(',')
            }
            self.steps += &step;
            if !point.is_empty() {
                if !self.points.is_empty() {
                    self.points.push(',')
                }
                self.points += &point
            }
        }
        self.events.insert(event);
        self.count = next;
        self.before.clear();
        Ok(())
    }
    pub fn finish(&mut self, status: &str, diag: &J) -> Box<RawValue> {
        let terminal = json!({"cursor":self.count,"status":status,"diagnostic":diag});
        let s = format!(
            r#"{{"checkpoints":[{}],"initial":{},"steps":[{}],"terminal":{}}}"#,
            self.points,
            json!(initial()),
            self.steps,
            terminal
        );
        debug_assert_eq!(s.len(), self.bytes + terminal.to_string().len());
        RawValue::from_string(s).unwrap()
    }
}
