import { assert, digest } from '../engine/csharp-protocol.js';
export const csharpPackageRef = 'content.csharp.book@1.0.0';
export const manifestDigest = 'd45bf9c7f459cd8034dfa0bfd0e0f10309b791a1970937979870794decd951e4';
type Asset = { file: string; sha256: string; bytes: number };
type Seal = {
  language: 'csharp';
  edition: '9';
  version: '1.0.1';
  judgeVersion: '1.1.0';
  sourceSha256: string;
  profileSha256: string;
  packageRef: typeof csharpPackageRef;
  buildId: string;
};
type Manifest = Seal & {
  chapters: (Asset & { chapter: number; count: number })[];
  onDemand: Asset;
  reference: Asset;
  scope: string;
  sourceNotice: string;
};
type Sample = { input: string; stdout: string };
type Brief = {
  inputRule: string;
  outputRule: string;
  groups: number;
  operations: string;
  sample: Sample;
  policy: string;
};
export type Stage = {
  level?: string;
  title?: string;
  id: string;
  task: string;
  input: string;
  starter: string;
  exercise: string | null;
  transfer?: string;
  brief?: Brief;
  briefs?: (Brief & { id: string })[];
};
export type CsharpLesson = {
  key: string;
  lesson: string;
  order: number;
  title: string;
  parent: string | null;
  sourceCoverage: 'seen' | 'partial' | 'toc-only';
  printed: number;
  bodyStartPdf: number | null;
  mode: 'guide' | 'self-check' | 'execute+judge';
  objective: string;
  prerequisite: string | null;
  principle: string;
  walkthrough: string;
  misconception: string;
  progress: boolean;
  support: string;
  activity?: { id: string; question: string; prompt: string };
  children?: string[];
  route?: string;
  path?: Stage[];
  project?: { title: string; steps: Stage[] };
  example?: {
    id: string;
    source: string;
    sample: Sample;
    inputRule: string;
    observe: string;
    title: string;
  };
  exercise?: Brief & { id: string; title: string; starter: string; goal: string };
};
type Chapter = Seal & { chapter: number; lessons: CsharpLesson[] };
type Help = { hints: string[]; reference?: string; explanation: string; expected?: string };
export function csharpExercise(chapter: Chapter, id: string) {
  const exercise = chapter.lessons.find((n) => n.exercise?.id === id)?.exercise;
  assert(exercise && chapter.packageRef === csharpPackageRef && chapter.judgeVersion === '1.1.0');
  return exercise;
}
export function isCsharpLesson(chapter: Chapter, id: string) {
  return (
    chapter.packageRef === csharpPackageRef &&
    chapter.lessons.some((n) => n.lesson === id && n.progress)
  );
}
export function isCsharpDocument(chapter: Chapter, id: string) {
  return (
    chapter.packageRef === csharpPackageRef &&
    (id === 'csharp.document.free' ||
      chapter.lessons.some((n) => n.lesson === id || n.example?.id === id || n.exercise?.id === id))
  );
}
async function read<T>(url: URL, hash: string, size?: number) {
  const response = await fetch(url);
  assert(response.ok, 'E_LOAD');
  const bytes = await response.arrayBuffer();
  assert(
    (size === undefined || bytes.byteLength === size) && (await digest(bytes)) === hash,
    'E_ASSET',
  );
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as T;
}
export async function loadCsharpCourse(base: URL, buildId: string, profileSha: string) {
  const manifest = await read<Manifest>(new URL('manifest-1.0.0.json', base), manifestDigest);
  assert(
    manifest.version === '1.0.1' &&
      manifest.buildId === buildId &&
      manifest.profileSha256 === profileSha &&
      manifest.packageRef === csharpPackageRef &&
      manifest.judgeVersion === '1.1.0',
    'E_VERSION',
  );
  async function part<T extends Seal>(a: Asset) {
    const obj = await read<T>(new URL(a.file, base), a.sha256, a.bytes);
    for (const key of [
      'buildId',
      'sourceSha256',
      'profileSha256',
      'packageRef',
      'language',
      'edition',
      'version',
      'judgeVersion',
    ] as const)
      assert(obj[key] === manifest[key], 'E_VERSION');
    return obj;
  }
  let answers: Record<string, Help> | undefined;
  async function answer(id: string) {
    answers ??= (await part<Seal & { answers: Record<string, Help> }>(manifest.onDemand)).answers;
    assert(Object.hasOwn(answers, id), 'E_ACTIVITY');
    return answers[id];
  }
  return {
    scope: manifest.scope,
    sourceNotice: manifest.sourceNotice,
    async chapter(n: number) {
      const a = manifest.chapters.find((c) => c.chapter === n);
      assert(a, 'E_CHAPTER');
      return part<Chapter>(a);
    },
    async reference() {
      return (
        await part<Seal & { reference: { lesson: string; note: string } }>(manifest.reference)
      ).reference;
    },
    attempt(id: string) {
      let level = 0;
      return {
        get assistance() {
          return ['independent', 'hint', 'solution'][level];
        },
        async hint(step: 1 | 2 | 3) {
          assert([1, 2, 3].includes(step));
          const h = await answer(id);
          level = Math.max(level, 1);
          return h.hints[step - 1];
        },
        async solution() {
          const h = await answer(id);
          level = 2;
          return structuredClone(h);
        },
      };
    },
  };
}
