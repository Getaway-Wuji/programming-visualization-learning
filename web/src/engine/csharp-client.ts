import {
  assert,
  decode,
  digest,
  utf8,
  validateRequest,
  validateResponse,
  csharpJudgeInput,
  type CsharpRequest,
  type CsharpResponse,
  type Bank,
} from './csharp-protocol.js';
import { verifyCsharpTrace } from './csharp-player.js';
type Options = {
  store?: import('./module').ModuleStore;
  wasm: URL;
  worker: URL;
  profiles: URL;
  buildId: string;
  profileSha: string;
};
export type Binding = {
  packageRef: 'content.csharp.book@1.0.0';
  document: string;
  generation: string;
  epoch: string;
};
type Ticket = { key: string; valid: () => boolean };
const tickets = new WeakMap<CsharpResponse, Ticket>();
function freeze(obj: unknown) {
  if (obj && typeof obj === 'object' && !Object.isFrozen(obj)) {
    for (const value of Object.values(obj)) freeze(value);
    Object.freeze(obj);
  }
}
export function currentCsharpExecution(r: CsharpResponse, req: CsharpRequest, binding: Binding) {
  const t = tickets.get(r);
  return !!t && t.valid() && t.key === JSON.stringify([req, binding]);
}
export function acceptedCsharpExecution(r: CsharpResponse, req: CsharpRequest, binding: Binding) {
  return (
    currentCsharpExecution(r, req, binding) &&
    req.operation === 'judge' &&
    r.judgement?.passed === true
  );
}
export function beforeDeadline(elapsed: number) {
  return elapsed < 1000;
}
export class CsharpClient {
  #epoch = 0;
  #kill?: () => void;
  #module?: WebAssembly.Module;
  #bank?: Bank;
  #options: Options;
  #requests = new Set<string>();
  #revisions = new Map<string, string>();
  constructor(o: Options) {
    this.#options = structuredCloneOptions(o);
  }
  invalidate() {
    this.#epoch++;
    this.#kill?.();
    this.#kill = undefined;
  }
  cancel() {
    this.invalidate();
  }
  judgeInput(profile: string, index: number) {
    assert(this.#bank);
    return csharpJudgeInput(this.#bank, profile, index);
  }
  analyze(
    req: Omit<Extract<CsharpRequest, { operation: 'analyze' }>, 'operation'>,
    binding: Binding,
  ) {
    return this.run({ ...req, operation: 'analyze' }, binding);
  }
  async run(request: CsharpRequest, context: Binding): Promise<CsharpResponse> {
    this.invalidate();
    const epoch = this.#epoch,
      t0 = performance.now(),
      started = t0 + performance.timeOrigin;
    const req = structuredClone(request),
      binding = structuredClone(context),
      key = JSON.stringify([req, binding]);
    const raw = validateRequest(req);
    const o = this.#options;
    assert(
      binding.packageRef === 'content.csharp.book@1.0.0' &&
        binding.document &&
        binding.generation &&
        binding.epoch &&
        !this.#requests.has(req.runId),
      'E_IDENTITY',
    );
    this.#requests.add(req.runId);
    const aborter = new AbortController();
    let worker: Worker | undefined;
    let reject!: (e: Error) => void;
    const cancelled = new Promise<never>((_, fail) => {
      reject = fail;
    });
    this.#kill = () => {
      aborter.abort();
      worker?.terminate();
      reject(Error('E_CANCELLED'));
    };
    const timer = setTimeout(() => {
      reject(Error('E_DEADLINE'));
      aborter.abort();
      worker?.terminate();
    }, 1000);
    const valid = () => epoch === this.#epoch && key === JSON.stringify([request, context]);
    const guard = () => {
      assert(valid(), 'E_STALE');
      assert(beforeDeadline(performance.now() - t0), 'E_DEADLINE');
    };
    async function load(url: URL, sha: string) {
      const res = await fetch(url, { signal: aborter.signal });
      assert(res.ok, 'E_LOAD');
      const data = await res.arrayBuffer();
      assert((await digest(data)) === sha, 'E_ASSET');
      return data;
    }
    const work = async () => {
      const [module, bank, sourceSha, inputSha] = await Promise.all([
        o.store
          ? o.store.load(aborter.signal, guard)
          : (this.#module ?? load(o.wasm, o.buildId).then((b) => WebAssembly.compile(b))),
        this.#bank ??
          load(o.profiles, o.profileSha).then(
            (b) => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(b)) as Bank,
          ),
        digest(utf8(req.source)),
        digest(utf8(req.operation === 'execute' ? req.input : raw)),
      ]);
      guard();
      const rev = JSON.stringify([binding, req.sourceRevision]);
      assert(!this.#revisions.has(rev) || this.#revisions.get(rev) === sourceSha, 'E_REVISION');
      this.#revisions.set(rev, sourceSha);
      if (!o.store) this.#module = module;
      this.#bank = bank;
      const w = (worker = new Worker(o.worker, { type: 'module' }));
      const data = await new Promise<{
        buf: Uint8Array<ArrayBuffer>;
        sha: string;
        pages: number;
        failure?: string;
      }>((resolve, fail) => {
        w.onerror = () => fail(Error('E_WORKER'));
        w.onmessageerror = () => fail(Error('E_MESSAGE'));
        w.onmessage = (e) => resolve(e.data);
        w.postMessage({ raw, started, module, buildId: o.buildId, sourceSha, inputSha });
      });
      guard();
      assert(!data.failure, data.failure);
      assert(
        data.buf instanceof Uint8Array &&
          data.pages <= 2048 &&
          (await digest(data.buf)) === data.sha,
      );
      const r: CsharpResponse = decode(new TextDecoder('utf-8', { fatal: true }).decode(data.buf));
      validateResponse(req, r, data.buf.length, o.buildId, bank);
      if (r.replay)
        verifyCsharpTrace(
          r,
          req.operation === 'execute'
            ? req.input
            : req.operation === 'judge'
              ? csharpJudgeInput(bank, req.profile, req.reviewCase)
              : '',
        );
      freeze(r);
      guard();
      tickets.set(r, { key, valid });
      return r;
    };
    try {
      return await Promise.race([work(), cancelled]);
    } finally {
      clearTimeout(timer);
      worker?.terminate();
      if (this.#epoch === epoch) this.#kill = undefined;
    }
  }
}
function structuredCloneOptions(o: Options) {
  return { ...o, wasm: new URL(o.wasm), profiles: new URL(o.profiles), worker: new URL(o.worker) };
}
