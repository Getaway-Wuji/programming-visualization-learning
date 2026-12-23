import {
  assert,
  equal,
  keys,
  utf8,
  csharpPositions,
  type CsharpResponse,
  type State,
  type Step,
} from './csharp-protocol.js';
const events = new Set(
  'scope-enter scope-exit declare assign alloc read-index write-index length unary binary convert branch loop jump call return input parse output release end'.split(
    ' ',
  ),
);
const initial: State = {
  allocator: { frame: 1, object: 1, scope: 1, slot: 1, temp: 1 },
  arrays: {},
  control: [0, 'ready'],
  frames: {},
  inputOffset: 0,
  output: '',
  slots: {},
  temps: {},
};
function int(n: unknown) {
  return typeof n === 'number' && Number.isInteger(n) && n >= -2147483648 && n <= 2147483647;
}
function check(s: State) {
  const alloc = s.allocator;
  let caller: number | null = null;
  for (const [key, f] of Object.entries(s.frames)) {
    assert(
      +key < alloc.frame &&
        f.caller === caller &&
        f.method > 0 &&
        f.returnNode > 0 &&
        Array.isArray(f.scopes) &&
        f.scopes.every((x) => x > 0 && x < alloc.scope),
    );
    caller = +key;
  }
  for (const [key, slot] of Object.entries(s.slots))
    assert(
      +key < alloc.slot &&
        s.frames[slot.frame]?.scopes.includes(slot.scope) &&
        typeof slot.assigned === 'boolean',
    );
  for (const [key, tmp] of Object.entries(s.temps)) assert(+key < alloc.temp && tmp.node > 0);
  for (const cell of [...Object.values(s.slots), ...Object.values(s.temps)]) {
    const x = cell.value;
    if ('assigned' in cell && !cell.assigned) {
      assert(x === null);
      continue;
    }
    switch (cell.type) {
      case 'int':
        assert(int(x));
        break;
      case 'bool':
        assert(typeof x === 'boolean');
        break;
      case 'string':
        assert(x === null || typeof x === 'string');
        break;
      case 'null':
      case 'void':
        assert(x === null);
        break;
      case 'int[]':
        assert(x === null || (typeof x === 'number' && s.arrays[x]));
        break;
      default:
        throw Error('cell');
    }
  }
}
function apply(state: State, step: Step, back: boolean) {
  const seen = new Set<string>();
  for (const change of back ? [...step.changes].reverse() : step.changes) {
    const [path, prev, next] = change;
    assert(
      change.length === 3 &&
        !seen.has(path) &&
        /^(control|inputOffset|output|allocator\.(scope|slot|frame|object|temp)|frames\.[1-9]\d*(\.scopes)?|(slots|temps)\.[1-9]\d*|arrays\.[1-9]\d*(\.(0|[1-9]\d*))?)$/.test(
          path,
        ),
    );
    seen.add(path);
    const parts = path.split('.');
    const field = parts.pop()!;
    let target = state as unknown as Record<string, unknown>;
    for (const s of parts) target = target[s] as Record<string, unknown>;
    const value = back ? prev : next;
    assert(equal(target[field] ?? null, back ? next : prev));
    if (Array.isArray(target))
      assert(+field < target.length && int(value) && step.event === 'write-index');
    if (parts[0] === 'allocator') assert(typeof prev === 'number' && next === prev + 1);
    if (parts[0] === 'arrays' && parts.length === 1 && value !== null)
      assert(Array.isArray(value) && value.length <= 262144 && value.every(int));
    if (path === 'output')
      assert(
        step.event === 'output' &&
          typeof next === 'string' &&
          typeof prev === 'string' &&
          next.startsWith(prev) &&
          utf8(next).length <= 16384,
      );
    if (path === 'inputOffset') assert(step.event === 'input' && Number(next) >= Number(prev));
    if (path === 'control') assert(equal(next, [step.nodeId, step.event]));
    if (value === null) delete target[field];
    else target[field] = typeof value === 'object' ? structuredClone(value) : value;
  }
  assert(seen.has('control'));
}
export function projectCsharpStep(state: State, step: Step, cursor: number, back = false) {
  assert(step.seq === cursor + (back ? 0 : 1) && events.has(step.event));
  const result = structuredClone(state);
  apply(result, step, back);
  check(result);
  return result;
}
export function verifyCsharpTrace(r: CsharpResponse, input: string) {
  const p = r.replay;
  assert(p);
  const { initialState, steps, checkpoints } = p.trace;
  assert(
    equal(initial, initialState) &&
      equal(initial, checkpoints[0]) &&
      Object.keys(checkpoints).length === 1 + Math.floor(steps.length / 128),
  );
  const state = structuredClone(initial);
  const offsets = csharpPositions(input);
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    keys(step, 'seq nodeId event info changes');
    assert(
      step.seq === i + 1 && events.has(step.event) && r.nodeMap[step.nodeId - 1] && step.nodeId > 0,
    );
    if (step.event === 'end') assert(i === steps.length - 1);
    const id = state.allocator.object;
    apply(state, step, false);
    if (step.event === 'alloc') assert(state.arrays[id] && state.allocator.object === id + 1);
    if (step.event === 'input') assert(offsets.has(state.inputOffset));
    check(state);
    if (step.seq % 128 === 0) assert(equal(state, checkpoints[step.seq]));
  }
  assert((steps.at(-1)?.event === 'end') === (p.terminal.status === 'completed'));
  if (r.judgement) assert(r.judgement.cases[r.judgement.reviewCase].stdout === state.output);
  if (p.terminal.status === 'completed')
    assert(
      !Object.keys(state.frames).length &&
        !Object.keys(state.slots).length &&
        !Object.keys(state.temps).length &&
        !Object.keys(state.arrays).length,
    );
  return state;
}
export class CsharpPlayer {
  #state = structuredClone(initial);
  #trace: NonNullable<CsharpResponse['replay']>['trace'];
  #cursor = 0;
  #playing = false;
  constructor(r: CsharpResponse, input: string) {
    verifyCsharpTrace(r, input);
    this.#trace = structuredClone(r.replay!.trace);
  }
  get cursor() {
    return this.#cursor;
  }
  get state() {
    return structuredClone(this.#state);
  }
  get playing() {
    return this.#playing;
  }
  play() {
    this.#playing = true;
  }
  pause() {
    this.#playing = false;
  }
  tick() {
    if (this.playing && this.cursor < this.#trace.steps.length) this.seek(this.cursor + 1);
    if (this.cursor === this.#trace.steps.length) this.pause();
  }
  seek(to: number) {
    assert(Number.isInteger(to) && to >= 0 && to <= this.#trace.steps.length);
    const cp = to - (to % 128);
    if (Math.abs(this.cursor - to) > to - cp + 1) {
      this.#state = structuredClone(this.#trace.checkpoints[cp]);
      this.#cursor = cp;
    }
    while (this.cursor < to) apply(this.#state, this.#trace.steps[this.#cursor++], false);
    while (this.cursor > to) apply(this.#state, this.#trace.steps[--this.#cursor], true);
  }
}
