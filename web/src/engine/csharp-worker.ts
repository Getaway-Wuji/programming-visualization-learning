import { digest, decode, validateRequest, utf8 } from './csharp-protocol.js';
type Abi = WebAssembly.Exports & {
  memory: WebAssembly.Memory;
  prepare(n: number): number;
  evaluate(): number;
  result(): number;
};
self.onmessage = async ({
  data: { raw, buildId, module, started, sourceSha, inputSha },
}: MessageEvent) => {
  try {
    const req = decode(raw);
    if (sourceSha !== undefined) {
      validateRequest(req);
      if (
        (await digest(utf8(req.source))) !== sourceSha ||
        (await digest(utf8(req.operation === 'execute' ? req.input : raw))) !== inputSha
      )
        throw Error('E_IDENTITY');
    }
    const bytes = new TextEncoder().encode(buildId + raw);
    if (bytes.length > 65600) throw Error('E_REQUEST_LIMIT');
    if (!/^[a-f0-9]{64}$/.test(buildId) || req.language !== 'csharp') throw Error('E_REQUEST');
    const { exports } = await WebAssembly.instantiate(module as WebAssembly.Module, {
      clock: { elapsed: () => performance.timeOrigin + performance.now() - started },
    });
    const abi = exports as Abi;
    const p = abi.prepare(bytes.length);
    if (!p) throw Error('E_REQUEST_LIMIT');
    new Uint8Array(abi.memory.buffer, p, bytes.length).set(bytes);
    const start = performance.now();
    const length = abi.evaluate();
    const coreMs = performance.now() - start;
    if (length > 16777216) throw Error('E_RESULT_LIMIT');
    const buf = new Uint8Array(abi.memory.buffer, abi.result(), length).slice();
    const sha = await digest(buf);
    self.postMessage(
      { buf, sha, coreMs, pages: abi.memory.buffer.byteLength / 65536 },
      { transfer: [buf.buffer] },
    );
  } catch (e) {
    self.postMessage({ failure: e instanceof Error ? e.message : 'engine' });
  }
};
