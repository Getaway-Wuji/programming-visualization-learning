interface Exports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  inbox: () => number;
  execute_kotlin: (size: number, remaining: number) => number;
  output_len: () => number;
}
self.onmessage = ({ data: { id, module, buffer, remaining, buildId } }: MessageEvent) => {
  const start = performance.now();
  try {
    const instance = new WebAssembly.Instance(module, { env: { now: () => performance.now() } });
    const api = instance.exports as Exports;
    const addr = api.inbox();
    const available = Math.floor(remaining - performance.now() + start);
    if (available <= 0) {
      self.postMessage({ id, code: 'E_DEADLINE' });
      return;
    }
    if (buffer.byteLength <= 65536) {
      const view = new Uint8Array(api.memory.buffer, addr, 64 + buffer.byteLength);
      view.set(new TextEncoder().encode(buildId));
      view.set(new Uint8Array(buffer), 64);
    }
    const pointer = api.execute_kotlin(buffer.byteLength, available);
    const pages = api.memory.buffer.byteLength / 65536;
    const result = api.memory.buffer.slice(pointer, pointer + api.output_len());
    if (new Uint8Array(result)[0] === 69) {
      self.postMessage({ id, code: new TextDecoder().decode(result) });
      return;
    }
    self.postMessage({ id, buffer: result, pages }, { transfer: [result] });
  } catch {
    self.postMessage({ id, code: 'E_WASM_TRAP' });
  }
};
export {};
