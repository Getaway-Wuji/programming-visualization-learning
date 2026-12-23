import { build } from '../generated/go/build';
import { hash } from '../engine/go-protocol';
import { verify } from '../engine/go-player';
import manifestDigest from '../generated/learning-navigation/go-manifest';
import type { Exercise, GoLesson, Pathway } from './identities';
export { store } from '../engine/go-client';
const base = new URL(
  import.meta.env.BASE_URL + 'content/go/',
  globalThis.location?.origin ?? 'http://localhost',
);
type Asset = { path: string; sha256: string; bytes?: number };
async function read<T>(a: Asset) {
  const response = await fetch(new URL(a.path, base));
  verify(response.ok);
  const data = new Uint8Array(await response.arrayBuffer());
  verify((!a.bytes || data.length === a.bytes) && (await hash(data)) === a.sha256);
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data)) as T;
}
export async function openBook() {
  const manifest = await read<{ assets: Asset[]; engineBuild: typeof build }>({
    path: 'manifest.json',
    sha256: manifestDigest,
  });
  verify(
    manifest.engineBuild.wasmSha256 === build.wasmSha256 &&
      manifest.engineBuild.profilesSha256 === build.profilesSha256,
  );
  function part<T>(file: string) {
    const a = manifest.assets.find((x) => x.path === file);
    verify(a);
    return read<T>(a);
  }
  const [catalog, paths, exercises] = await Promise.all([
    part<{ study: { limits: string; lineage: string } }>('catalog.json'),
    part<Pathway[]>('paths.json'),
    part<Exercise[]>('exercises.json'),
  ]);
  paths.forEach((p, i) =>
    p.steps.forEach((s, j) => {
      s.id = 'stage.' + i + '.' + j;
    }),
  );
  const all = paths.flatMap((p) => p.steps);
  let hints: string[] = [];
  return {
    paths,
    scope: catalog.study.limits,
    sourceNotice: catalog.study.lineage,
    async chapter(file: string, id: string) {
      const n = (await part<GoLesson[]>(file)).find((x) => x.id === id);
      verify(n);
      hints = n.hints;
      return {
        ...n,
        lesson: n.id,
        path: all.filter((s) => s.returnTo === id),
        exercise: exercises.find((q) => q.lesson === id),
      };
    },
    attempt(id: string) {
      return {
        hint: async (i: number) => hints[i - 1],
        solution: async () => {
          const a = (await part<{ id: string; source: string }[]>('solutions.json')).find(
            (x) => x.id === id,
          );
          verify(a);
          return { reference: a.source, explanation: '读一遍，再用自己的输入检验边界。' };
        },
      };
    },
  };
}
