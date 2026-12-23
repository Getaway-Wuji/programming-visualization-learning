export type GoSlot = { id: number; name: string; frame: number; type: string; value: unknown };
export type GoState = {
  cursor: number;
  control: null | { nodeId: number; phase: string; value: unknown };
  inputBytes: number[];
  inputCursor: number;
  outputBytes: number[];
  nextIds: number[];
  features: string[];
  frames: {
    id: number;
    name: string;
    site: number;
    scopes: number[][];
    loops: unknown[];
    pending: unknown[];
  }[];
  bindings: Record<string, GoSlot>;
  objects: Record<string, { id: number; length: number; data: number[]; kind: string }>;
};
type Change = { component: keyof GoState; key: string; before: unknown; after: unknown };
export type GoStep = {
  index: number;
  kind: string;
  nodeId: number;
  range: [number, number];
  changes: Change[];
};
export type GoReplay = {
  initial: GoState;
  terminal: GoState;
  steps: GoStep[];
  checkpoints: GoState[];
};
export function verify(x: unknown): asserts x {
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
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && same(Reflect.get(a, k), Reflect.get(b, k)))
  );
}
function valid(s: GoState) {
  verify(
    Number.isInteger(s.cursor) &&
      s.cursor >= 0 &&
      Number.isInteger(s.inputCursor) &&
      s.inputCursor >= 0 &&
      s.inputCursor <= s.inputBytes.length &&
      s.nextIds.length === 3 &&
      s.nextIds.every((n) => Number.isSafeInteger(n) && n > 0),
  );
  const used = new Set<number>();
  let id = 0;
  for (const f of s.frames) {
    verify(f.id > id && f.id < s.nextIds[0] && f.scopes.length > 0);
    id = f.id;
    for (const scope of f.scopes)
      for (const slot of scope) {
        const x = s.bindings[slot];
        verify(
          x?.frame === id && slot > 0 && slot < s.nextIds[1] && x.id === slot && !used.has(slot),
        );
        used.add(slot);
        const v = x.value as Record<string, number>;
        if (x.type === '[]int') {
          const { backing, offset, len, cap } = v;
          verify(
            [offset, len, cap].every((n) => Number.isSafeInteger(n) && n >= 0) &&
              len <= cap &&
              (backing === null ? offset + cap === 0 : s.objects[backing]?.length === offset + cap),
          );
        } else if (x.type.startsWith('[')) {
          verify(x.type === '[' + s.objects[v.object]?.length + ']int');
        }
      }
  }
  verify(used.size === Object.keys(s.bindings).length);
  for (const [key, o] of Object.entries(s.objects))
    verify(
      o.id > 0 &&
        String(o.id) === key &&
        o.id < s.nextIds[2] &&
        o.data.length === o.length &&
        o.length <= 64 &&
        o.data.every((n) => Number.isInteger(n) && n >= -2147483648 && n <= 2147483647),
    );
}
function apply(s: GoState, step: GoStep, back: boolean): GoState {
  verify(step.index === s.cursor + (back ? 0 : 1));
  const next = { ...s };
  const seen = new Set<string>();
  for (const c of step.changes) {
    const { key: k, component: t } = c;
    verify(Object.hasOwn(s, t) && !seen.has(t + ':' + k));
    seen.add(t + ':' + k);
    const old = back ? c.after : c.before,
      v = back ? c.before : c.after;
    if (t === 'outputBytes') {
      const tail = c.after as number[];
      verify(
        c.before === null &&
          Array.isArray(tail) &&
          String(s.outputBytes.length - (back ? tail.length : 0)) === k &&
          (!back || same(s.outputBytes.slice(Number(k)), tail)),
      );
      next.outputBytes = back ? s.outputBytes.slice(0, Number(k)) : s.outputBytes.concat(tail);
    } else if (t === 'bindings' || t === 'objects') {
      verify(/^[1-9]\d*$/.test(k) && same(s[t][k] ?? null, old));
      if (s[t] === next[t]) Reflect.set(next, t, { ...s[t] });
      if (v === null) Reflect.deleteProperty(next[t], k);
      else Reflect.set(next[t], k, v);
    } else {
      verify(k === '' && t !== 'inputBytes' && same(s[t], old));
      Reflect.set(next, t, v);
    }
  }
  verify(next.cursor === s.cursor + (back ? -1 : 1));
  if (!back) {
    verify(
      next.control?.nodeId === step.nodeId &&
        next.control.phase === step.kind &&
        next.inputCursor >= s.inputCursor &&
        next.nextIds.every((v, i) => v >= s.nextIds[i]),
    );
    valid(next);
  }
  return next;
}
export class GoPlayer {
  readonly replay: GoReplay;
  #state: GoState;
  get state() {
    return structuredClone(this.#state);
  }
  get cursor() {
    return this.#state.cursor;
  }
  constructor(r: GoReplay, positions?: Map<number, number[]>) {
    this.replay = r;
    this.#state = r.initial;
    valid(r.initial);
    verify(
      r.initial.cursor === 0 &&
        same(r.initial.nextIds, [1, 1, 1]) &&
        r.initial.frames.length === 0 &&
        r.initial.inputCursor === 0 &&
        r.initial.outputBytes.length === 0 &&
        r.steps.length <= 20000,
    );
    let n = 0,
      s = r.initial;
    for (const step of r.steps) {
      verify(
        step.index === s.cursor + 1 && (!positions || same(positions.get(step.nodeId), step.range)),
      );
      s = apply(s, step, false);
      if (s.cursor % 128 === 0 || s.cursor === r.steps.length) verify(same(s, r.checkpoints[n++]));
    }
    verify(n === r.checkpoints.length && same(r.terminal, s));
  }
  forward() {
    if (this.cursor === this.replay.steps.length) return false;
    this.#state = apply(this.#state, this.replay.steps[this.cursor], false);
    return true;
  }
  back() {
    if (!this.cursor) return false;
    this.#state = apply(this.#state, this.replay.steps[this.cursor - 1], true);
    return true;
  }
  seek(cursor: number) {
    verify(Number.isInteger(cursor) && cursor >= 0 && cursor <= this.replay.steps.length);
    this.#state =
      this.replay.checkpoints.findLast((x) => x.cursor <= cursor) ?? this.replay.initial;
    while (this.cursor < cursor) this.forward();
    return this.state;
  }
}
