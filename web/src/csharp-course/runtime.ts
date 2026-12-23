import worker from '../engine/csharp-worker.ts?worker&url';
import wasm from '../generated/c_viz_csharp_bg.wasm?url';
import build from '../generated/csharp-build';
import { ModuleStore } from '../engine/module';
import { CsharpClient } from '../engine/csharp-client';
import { loadCsharpCourse } from './identities';
const base = new URL(
  import.meta.env.BASE_URL + 'content/csharp/',
  globalThis.location?.origin ?? 'http://localhost',
);
export const store = new ModuleStore({}, { url: wasm, bytes: build.bytes, sha256: build.buildId });
export const createClient = () =>
  new CsharpClient({
    ...build,
    store,
    worker: new URL(worker, location.href),
    wasm: new URL(wasm, location.href),
    profiles: new URL('profiles.json', base),
  });
export const openBook = () => loadCsharpCourse(base, build.buildId, build.profileSha);
