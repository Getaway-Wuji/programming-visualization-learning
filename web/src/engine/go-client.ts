import { ModuleStore, claimEngineSlot } from './module';
import wasm from '../generated/go/go_bg.wasm?url';
export const store = new ModuleStore(
  {},
  { url: wasm, bytes: build.wasmBytes, sha256: build.wasmSha256 },
);
import { build } from '../generated/go/build';
import {
  goProtocol,
  bytes,
  validate,
  hash,
  same,
  verify,
  type GoIdentity,
  type GoResult,
  type GoRequest,
} from './go-protocol';
import type { GoPlayer } from './go-player';
const accepted = new WeakMap<
  GoResult,
  {
    request: GoRequest;
    identity: GoIdentity;
    pages: number;
    wasmSha256: string;
    current: () => boolean;
    player: GoPlayer | null;
  }
>();
export function acceptedGoExecution(x: GoResult) {
  const a = accepted.get(x);
  return a?.current() ? a : undefined;
}
export function currentGoExecution(x: GoResult) {
  return !!acceptedGoExecution(x);
}
export function withinGoDeadline(elapsed: number) {
  return elapsed >= 0 && elapsed < 1000;
}
function freeze<T>(x: T): T {
  if (x && typeof x === 'object' && !Object.isFrozen(x)) {
    Object.freeze(x);
    for (const v of Object.values(x)) if (v && typeof v === 'object') freeze(v);
  }
  return x;
}
export class GoClient {
  #revision = 0;
  #stop?: () => void;
  #identity: () => GoIdentity;
  constructor(identity: () => GoIdentity) {
    this.#identity = identity;
  }
  cancel() {
    this.#revision++;
    this.#stop?.();
    this.#stop = undefined;
  }
  run(source: string, input: string) {
    return this.#start('execute', source, { input });
  }
  analyze(source: string) {
    return this.#start('analyze', source, {});
  }
  judge(source: string, profile: string, reviewCase = 0) {
    return this.#start('judge', source, { profile, reviewCase });
  }
  #start(
    operation: GoRequest['operation'],
    source: string,
    extra: Pick<GoRequest, 'input' | 'profile' | 'reviewCase'>,
  ) {
    const begin = performance.now();
    this.cancel();
    const rev = this.#revision,
      identity = freeze({ ...this.#identity() });
    const current = () => this.#revision === rev && same(identity, this.#identity());
    const request = freeze({
      ...goProtocol,
      sourceRevision: identity.sourceRevision,
      runId: crypto.randomUUID(),
      operation,
      source,
      ...extra,
    });
    return new Promise<GoResult>((resolve, reject) => {
      const data = bytes(request);
      let worker: Worker | undefined,
        done = false;
      const aborter = new AbortController();
      const release = claimEngineSlot(() => this.cancel());
      const timer = setTimeout(
        () => finish('E_DEADLINE'),
        Math.max(0, 1000 - (performance.now() - begin)),
      );
      const finish = (failure?: string, result?: GoResult) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        release();
        aborter.abort();
        worker?.terminate();
        if (rev === this.#revision) this.#stop = undefined;
        if (failure) reject(Error(failure));
        else resolve(result!);
      };
      const check = () => {
        if (done) return false;
        if (!current()) finish('E_CANCELLED');
        else if (!withinGoDeadline(performance.now() - begin)) finish('E_DEADLINE');
        return !done;
      };
      this.#stop = () => finish('E_CANCELLED');
      store
        .load(aborter.signal, () => {
          if (!check()) throw Error('E_CANCELLED');
        })
        .then(
          (module) => {
            if (!check()) return;
            try {
              worker = new Worker(new URL('./go-worker.ts', import.meta.url), { type: 'module' });
              worker.onerror = worker.onmessageerror = () => finish('E_WORKER_FAILURE');
              worker.onmessage = async ({ data }) => {
                if (!check()) return;
                if (data.fault) return finish(data.fault);
                try {
                  const b = data.output;
                  verify(
                    b instanceof Uint8Array &&
                      b.length <= 16777216 &&
                      (await hash(b.slice())) === data.digest,
                  );
                  const x = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(b));
                  if (x.transport) return finish(x.transport);
                  const player = await validate(request, x, data.pages);
                  freeze(x);
                  if (!check()) return;
                  accepted.set(
                    x,
                    Object.freeze({
                      identity,
                      request,
                      pages: data.pages,
                      wasmSha256: build.wasmSha256,
                      current,
                      player,
                    }),
                  );
                  finish(undefined, x);
                } catch {
                  if (check()) finish('E_PROTOCOL_INVALID');
                }
              };
              worker.postMessage({ module, request: data });
            } catch {
              finish('E_WORKER_FAILURE');
            }
          },
          () => finish('E_MODULE_LOAD'),
        );
    });
  }
}
