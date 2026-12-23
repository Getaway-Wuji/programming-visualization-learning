import init, { execute_c6 } from '../generated/c6-teaching/c_viz_c6';

interface Message {
  operationId: string;
  module: WebAssembly.Module;
  buffer: ArrayBuffer;
  buildId: string;
  remainingMs: number;
}
const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<Message>) => void) | null;
  postMessage: (value: unknown, transfer?: Transferable[]) => void;
};
let consumed = false;
scope.onmessage = async ({ data }) => {
  if (consumed) return;
  consumed = true;
  const operationId = data?.operationId;
  try {
    if (
      !data ||
      Object.keys(data).length !== 5 ||
      !['operationId', 'module', 'buffer', 'buildId', 'remainingMs'].every((key) => key in data) ||
      typeof operationId !== 'string' ||
      !(data.module instanceof WebAssembly.Module) ||
      !(data.buffer instanceof ArrayBuffer) ||
      !data.buffer.byteLength ||
      data.buffer.byteLength > 65536 ||
      typeof data.buildId !== 'string' ||
      !/^[a-f0-9]{64}$/.test(data.buildId) ||
      !Number.isInteger(data.remainingMs) ||
      data.remainingMs < 1 ||
      data.remainingMs > 1000
    )
      throw new Error('E_PROTOCOL_INVALID');
    const start = performance.now();
    const wasm = await init({ module_or_path: data.module });
    const remaining = Math.floor(data.remainingMs - (performance.now() - start));
    if (remaining < 1) throw new Error('E_DEADLINE');
    const bytes = execute_c6(new Uint8Array(data.buffer), data.buildId, remaining);
    if (!bytes.byteLength || bytes.byteLength > 16777216) throw new Error('E_ENCODING_FAILURE');
    // wasm-bindgen returns a standalone copy of its output. Only transfer a
    // complete, independently owned buffer, never a view onto linear memory.
    const buffer =
      bytes.buffer instanceof ArrayBuffer &&
      bytes.buffer !== wasm.memory.buffer &&
      bytes.byteOffset === 0 &&
      bytes.byteLength === bytes.buffer.byteLength
        ? bytes.buffer
        : bytes.slice().buffer;
    scope.postMessage(
      { ok: true, operationId, buffer, wasmPages: wasm.memory.buffer.byteLength / 65536 },
      [buffer],
    );
  } catch (error) {
    const message = typeof error === 'string' ? error : error instanceof Error ? error.message : '';
    const code =
      error instanceof WebAssembly.RuntimeError
        ? 'E_WASM_TRAP'
        : /^E_[A-Z_]+$/.test(message)
          ? message
          : 'E_WORKER_FAILURE';
    scope.postMessage({ ok: false, operationId, code });
  }
};
