import { sha } from '../engine/kotlin-protocol';
import { ensure } from '../engine/kotlin-player';
import { digest, engine } from '../generated/learning-navigation/kotlin-catalog';
import { returnLesson } from './stages';
import type { KotlinLesson, Stage } from './identities';
export { store } from '../engine/kotlin-client';
type Asset = { bytes?: number; sha256: string };
async function read<T>(file: string, meta: Asset) {
  const r = await fetch(import.meta.env.BASE_URL + 'content/kotlin/' + file);
  ensure(r.ok);
  const bytes = new Uint8Array(await r.arrayBuffer());
  ensure((!meta.bytes || meta.bytes === bytes.length) && (await sha(bytes)) === meta.sha256);
  return JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(bytes)) as T;
}
export async function openBook() {
  const index = await read<{
    book: { editionNote: string };
    files: Record<string, Asset>;
    engine: Asset;
  }>('index.json', { sha256: digest });
  ensure(index.engine.sha256 === engine.sha256);
  function part<T>(file: string) {
    return read<T>(file, index.files[file]);
  }
  const [{ steps }, keys] = await Promise.all([
    part<{ steps: Stage[] }>('paths.json'),
    part<{ id: string; expected: string }[]>('help/paths.json'),
  ]);
  const all = steps.map((s) => ({
    ...s,
    returnTo: returnLesson(s.ref),
    check: keys
      .find((k) => k.id === s.id)!
      .expected.replace(/E_NULLABLE/g, '空值诊断')
      .replace(/E_BOUNDS/g, '下标越界')
      .replace(/E_READ_ONLY/g, '只读列表不可写')
      .replace(/E_IMMUTABLE/g, '不能重绑')
      .replace(/KV116/g, '把三条记录的天数设为 -1、0、2 时')
      .replace(/EOF/g, '无输入行'),
  }));
  let exercise: KotlinLesson['practice'];
  return {
    scope:
      '支持 main、整数、字符串、空值判断、区间、函数和整数列表。Android、协程、Java 互操作等章节供阅读和自检。',
    sourceNotice: index.book.editionNote,
    paths: Array.from(new Set(all.map((s) => s.path)), (title) => ({
      title,
      steps: all.filter((s) => s.path === title),
    })),
    async chapter(file: string, id: string) {
      const n = (await part<KotlinLesson[]>(file)).find((x) => x.id === id);
      ensure(n);
      exercise = n.practice;
      return { ...n, path: all.filter((s) => s.returnTo === id) };
    },
    attempt(id: string) {
      ensure(exercise?.id === id);
      const q = exercise;
      return {
        hint: async (i: number) => q.hints[i - 1],
        solution: async () => {
          const a = await part<{ profile: string; why: string; source: string }>(q.solution);
          ensure(a.profile === id);
          return { reference: a.source, explanation: a.why };
        },
      };
    },
  };
}
