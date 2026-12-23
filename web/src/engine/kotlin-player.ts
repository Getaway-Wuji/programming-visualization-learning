export type Value = null | boolean | number | string | Value[] | { [key: string]: Value };
export type State = Record<string, Value>;
export type Range = { start: number; end: number };
export type Diagnostic = {
  code: string;
  byteRange: Range;
  nodeId: number | null;
  reason: string;
  nextInput: string;
  stage: string;
};
export type Step = {
  index: number;
  nodeId: number;
  event: string;
  skipped: number[];
  changes: { path: string; before: Value[]; after: Value[] }[];
};
export type Replay = {
  initial: State;
  steps: Step[];
  checkpoints: { cursor: number; state: State }[];
  terminal: { cursor: number; status: string; diagnostic: Diagnostic | null };
};
export function ensure(x: unknown): asserts x {
  if (!x) throw Error('E_PROTOCOL_INVALID');
}
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((k) => Object.hasOwn(b, k) && same(Reflect.get(a, k), Reflect.get(b, k)))
  );
}
export const events = new Set(
  'start scope-enter scope-exit declare assign arithmetic branch short-circuit safe-call elvis loop iteration call return resume input parse template list-create list-read list-write output error end value block-end'.split(
    ' ',
  ),
);
function apply(state: State, step: Step, reverse: boolean) {
  const visited = new Set<string>();
  for (const c of reverse ? [...step.changes].reverse() : step.changes) {
    const { path } = c;
    ensure(
      /^(next|pc|inputCursor|stdout|status|diagnostic|[sofr]\d+|b\d+\.[A-Za-z_]\w*|l\d+\.\d+|t\d+\.(result|block|\d+))$/.test(
        path,
      ) && !visited.has(path),
    );
    visited.add(path);
    const [old, value] = reverse ? [c.after, c.before] : [c.before, c.after];
    ensure(
      Array.isArray(old) &&
        Array.isArray(value) &&
        old.length <= 1 &&
        value.length <= 1 &&
        Object.hasOwn(state, path) === !!old.length &&
        same(state[path], old[0]),
    );
    if (value.length) state[path] = value[0];
    else delete state[path];
  }
}
function references(state: State) {
  const bound = Number(state.next);
  ensure(Number.isSafeInteger(state.next) && bound >= 1);
  for (const [k, v] of Object.entries(state)) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    if (k.startsWith('o'))
      ensure(
        k === 'o' + v.id &&
          Number(v.id) < bound &&
          (typeof v.data === 'string' || Array.isArray(v.data)),
      );
    if (k.startsWith('s')) ensure(Object.hasOwn(state, 'f' + v.frame));
    if (k.startsWith('b'))
      ensure(Object.hasOwn(state, 's' + k.slice(1, k.indexOf('.'))) && Number(v.id) < bound);
    const ref = v.value;
    if (ref && typeof ref === 'object' && !Array.isArray(ref) && 'ref' in ref)
      ensure(Object.hasOwn(state, 'o' + ref.ref));
  }
}
export function verifyReplay(r: Replay, nodes: number, inputBytes: number) {
  ensure(
    same(r.initial, {
      pc: null,
      next: 1,
      inputCursor: 0,
      stdout: '',
      status: 'running',
      diagnostic: null,
    }) &&
      r.steps.length <= 20000 &&
      r.terminal.cursor === r.steps.length &&
      r.checkpoints.length === Math.floor(r.steps.length / 128),
  );
  const state = { ...r.initial };
  const valid = (id: number) => Number.isInteger(id) && id > 0 && id <= nodes;
  for (let i = 0; i < r.steps.length; i++) {
    const s = r.steps[i];
    ensure(s.index === i + 1 && valid(s.nodeId) && events.has(s.event) && s.skipped.every(valid));
    const prior = Number(state.next),
      prev = Number(state.inputCursor);
    apply(state, s, false);
    ensure(
      state.pc === s.nodeId &&
        (state.next === prior || state.next === prior + 1) &&
        Number(state.inputCursor) >= prev &&
        Number(state.inputCursor) <= inputBytes &&
        typeof state.stdout === 'string',
    );
    references(state);
    if (s.index % 128 === 0) {
      const cp = r.checkpoints[s.index / 128 - 1];
      ensure(cp.cursor === s.index && same(cp.state, state));
    }
  }
  if (r.terminal.status !== 'limited')
    ensure(state.status === r.terminal.status && same(state.diagnostic, r.terminal.diagnostic));
  return state;
}
export class KotlinPlayer {
  private position = 0;
  private current: State;
  private replay: Replay;
  constructor(r: Replay) {
    this.replay = r;
    this.current = { ...r.initial };
  }
  get cursor() {
    return this.position;
  }
  get state() {
    return structuredClone(this.current);
  }
  seek(cursor: number) {
    const r = this.replay;
    ensure(Number.isInteger(cursor) && cursor >= 0 && cursor <= r.steps.length);
    const ix = Math.floor(cursor / 128);
    if (Math.abs(cursor - this.position) > cursor - ix * 128 + 1) {
      this.position = ix * 128;
      this.current = { ...(ix ? r.checkpoints[ix - 1].state : r.initial) };
    }
    while (this.position < cursor) apply(this.current, r.steps[this.position++], false);
    while (this.position > cursor) apply(this.current, r.steps[--this.position], true);
    return this.state;
  }
}
