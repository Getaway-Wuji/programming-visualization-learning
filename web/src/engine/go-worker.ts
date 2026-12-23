import init, { execute } from '../generated/go/go.js';
import { hash } from './go-protocol';
self.onmessage = async ({
  data,
}: MessageEvent<{ module: WebAssembly.Module; request: Uint8Array }>) => {
  let code = 'E_MODULE_LOAD';
  try {
    const lib = await init({ module_or_path: data.module });
    code = 'E_WASM_TRAP';
    const output = execute(data.request);
    const pages = lib.memory.buffer.byteLength / 65536;
    if (pages > 2048) throw RangeError();
    const digest = await hash(output.slice());
    postMessage({ output, digest, pages }, { transfer: [output.buffer] });
  } catch (e) {
    postMessage({ fault: e instanceof RangeError ? 'E_WASM_MEMORY' : code });
  }
};
