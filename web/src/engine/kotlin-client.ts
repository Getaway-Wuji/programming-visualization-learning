import { ModuleStore, claimEngineSlot } from './module';
import wasm from '../generated/kotlin.wasm?url';
import { engine } from '../generated/learning-navigation/kotlin-catalog';
export const store = new ModuleStore({}, { url: wasm, ...engine });
import { kotlinContract, kotlinPackage } from '../../../shared/contracts/kotlin-execution.mjs';
import {
  decode,
  sha,
  wire,
  encoder,
  type Request,
  type Operation,
  type Response,
} from './kotlin-protocol.js';
type Proof = {
  request: Request;
  pages: number;
  documentId: string;
  session: string;
  packageRef: string;
  current: () => boolean;
};
const accepted = new WeakMap<Response, Proof>();
export function acceptedKotlinExecution(r: Response) {
  const p = accepted.get(r);
  return p
    ? {
        request: { ...p.request },
        wasmPages: p.pages,
        documentId: p.documentId,
        session: p.session,
        packageRef: p.packageRef,
      }
    : null;
}
export function currentKotlinExecution(r: Response) {
  return accepted.get(r)?.current() ? acceptedKotlinExecution(r) : null;
}
function seal(x: unknown) {
  if (x && typeof x === 'object' && !Object.isFrozen(x)) {
    Object.freeze(x);
    for (const v of Object.values(x)) seal(v);
  }
}
export class KotlinClient {
  private serial = 0;
  private cancel?: () => void;
  private readonly session = crypto.randomUUID();
  private readonly hash = engine.sha256;
  constructor(private documentId = 'kotlin.document.free') {}
  invalidate() {
    this.serial++;
    this.cancel?.();
    this.cancel = undefined;
  }
  run(source: string, input = '', revision = 'free') {
    return this.start(source, revision, { operation: 'execute', input });
  }
  analyze(source: string, revision = 'free') {
    return this.start(source, revision, { operation: 'analyze' });
  }
  judge(source: string, profile: string, reviewCase = 0, revision = 'free') {
    return this.start(source, revision, { operation: 'judge', profile, reviewCase });
  }
  private start(source: string, sourceRevision: string, op: Operation) {
    const start = performance.now();
    this.invalidate();
    const generation = this.serial;
    const current = () => generation === this.serial;
    const runId = crypto.randomUUID();
    const q: Request = { ...kotlinContract, ...op, source, sourceRevision, runId };
    return new Promise<Response>((resolve, reject) => {
      let worker: Worker | undefined,
        done = false;
      const controller = new AbortController();
      const release = claimEngineSlot(() => this.invalidate());
      const finish = () => {
        controller.abort();
        release();
        clearTimeout(timer);
        done = true;
        worker?.terminate();
        if (current()) this.cancel = undefined;
      };
      function fail(code: string) {
        if (!done) {
          finish();
          reject(Error(code));
        }
      }
      const timer = setTimeout(() => fail('E_DEADLINE'), 1000);
      this.cancel = () => fail('E_CANCELLED');
      const launch = async () => {
        if (
          /[\ud800-\udfff]/u.test(source) ||
          (op.operation === 'execute' && /[\ud800-\udfff]/u.test(op.input))
        )
          return fail('E_REQUEST_INVALID');
        const bytes = wire(q);
        if (bytes.length > 65536) return fail('E_REQUEST_LIMIT');
        const [module, wireHash, sourceSha256] = await Promise.all([
          store.load(controller.signal, () => {
            if (!current()) throw Error('E_CANCELLED');
          }),
          sha(bytes),
          sha(encoder.encode(source)),
        ]);
        if (done) return;
        const remaining = 1000 - (performance.now() - start);
        if (remaining <= 0) return fail('E_DEADLINE');
        worker = new Worker(new URL('./kotlin-worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data }) => {
          if (done || !current()) return;
          if (!data || data.id !== runId) return fail('E_PROTOCOL_INVALID');
          if (data.code) return fail(data.code);
          try {
            if (!Number.isInteger(data.pages) || data.pages < 1 || data.pages > 2048)
              return fail('E_MEMORY_LIMIT');
            const result = decode(
              data.buffer,
              q,
              { runId, sourceRevision, sourceSha256, wireHash },
              this.hash,
            );
            seal(result);
            if (performance.now() - start >= 1000) return fail('E_DEADLINE');
            accepted.set(result, {
              request: q,
              pages: data.pages,
              session: this.session,
              documentId: this.documentId,
              packageRef: kotlinPackage,
              current,
            });
            finish();
            resolve(result);
          } catch {
            fail('E_PROTOCOL_INVALID');
          }
        };
        worker.onerror = worker.onmessageerror = () => fail('E_WORKER_FAILURE');
        worker.postMessage(
          { module, id: runId, remaining, buffer: bytes.buffer, buildId: this.hash },
          [bytes.buffer],
        );
      };
      launch().catch((e) => fail(e.message === 'E_MODULE_LOAD' ? e.message : 'E_WORKER_FAILURE'));
    });
  }
}
