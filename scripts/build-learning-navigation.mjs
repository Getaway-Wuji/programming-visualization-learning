import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isTeachingEditorial } from '../shared/contracts/teaching-editorial.mjs';

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const title = (node) =>
  [node.number, node.title].filter((part) => part !== undefined && part !== '').join(' ');
const output = 'web/src/generated/learning-navigation';
mkdirSync(output, { recursive: true });
const cIndex = read('content/c/primer6-learning/index-1.0.0.json');
const cManifest = read('content/c/primer6-teaching/manifest-2.0.0.json');
const cTitles = new Map(cManifest.nodes.map((node) => [`node.${node.id}`, node.titleDisplay]));
const draftLinks = [];
const cPrograms = Object.fromEntries(
  read('content/c/primer6-teaching/source-2.0.0.json').chapters.flatMap((chapter) =>
    chapter.nodes
      .filter((node) => node.programRefs.length)
      .map((node) => [node.ref.id, node.programRefs.map((ref) => ref.id)]),
  ),
);
const example = (language, lesson, title, step = '', document = lesson) => {
  assert(lesson && title && document);
  const href = '/' + language + '/example/' + lesson + (step ? '?step=' + step : '');
  draftLinks.push([language, document, step ? step + ' · ' + title : title, href]);
};
const practiceCatalog = {
  c: cIndex.exercises.map(([id, node]) => {
    const title = cTitles.get(node);
    assert(title, `Missing C exercise title for ${id}`);
    return [id, title, `/practice/${id}`];
  }),
};
for (const language of ['python', 'java', 'cpp', 'rust', 'mysql', 'go', 'kotlin', 'csharp']) {
  const sourceLanguage =
    language === 'python' ? 'python3' : language === 'rust' ? 'rust2018' : language;
  const folder = `content/${sourceLanguage}/course`;
  const articleCourse = language === 'python' || language === 'java';
  let release = null;
  if (articleCourse) {
    const current = read(`content/build/${sourceLanguage}-course-current.json`);
    assert.deepEqual(Object.keys(current), ['releaseFile']);
    assert(
      typeof current.releaseFile === 'string' &&
        current.releaseFile.startsWith(`${sourceLanguage}-course-editorial-`) &&
        !/[\\/]/u.test(current.releaseFile),
    );
    release = read(`content/build/${current.releaseFile}`);
    const editorialId = language === 'java' ? 'editorial.java.runoob' : 'editorial.python.runoob3';
    assert(isTeachingEditorial(release.editorialRef, editorialId));
    assert.equal(
      current.releaseFile,
      `${sourceLanguage}-course-editorial-${release.editorialRef.version}.json`,
    );
    assert.equal(
      release.manifestFile,
      `manifest-1.0.0-editorial-${release.editorialRef.version}.json`,
    );
  }
  const manifestBytes = readFileSync(
    `${folder}/${language === 'kotlin' ? 'index.json' : language === 'go' ? 'catalog.json' : (release?.manifestFile ?? 'manifest-1.0.0.json')}`,
  );
  if (release) {
    assert.equal(manifestBytes.length, release.manifestBytes);
    assert.equal(
      createHash('sha256').update(manifestBytes).digest('hex'),
      release.manifestSha256,
      `${language}: active navigation manifest hash`,
    );
  }
  const manifest = JSON.parse(manifestBytes);
  if (release) assert.deepEqual(manifest.editorialRef, release.editorialRef);
  const subjects = [];
  const lessons = [];
  if (language === 'kotlin') {
    const { copyFileSync, mkdirSync } = await import('node:fs');
    const dst = 'web/public/content/kotlin/';
    for (const file of ['index.json', ...Object.keys(manifest.files)]) {
      mkdirSync(dst + file.slice(0, file.lastIndexOf('/') + 1), { recursive: true });
      copyFileSync(folder + '/' + file, dst + file);
    }
    copyFileSync(
      'engine/kotlin/target/wasm32-unknown-unknown/release/c_viz_kotlin.wasm',
      'web/src/generated/kotlin.wasm',
    );
    const profiles = {},
      catalog = [],
      stages = read(folder + '/paths.json').steps.map((s) => 'kotlin.stage.' + s.id);
    for (const n of manifest.items) {
      const path = '/kotlin/lesson/' + n.id;
      subjects.push([n.id, n.title, path]);
      catalog.push([n.path, n.id, n.title, n.parent, n.kind, n.exercise]);
      if (n.kind === 'read-check' || n.exercise)
        lessons.push([n.id, n.title, path, n.exercise ? 'practice' : 'reading']);
      if (n.exercise) {
        const test = manifest.tests.find((t) => t.profile === n.exercise);
        const q = read(folder + '/' + n.path).find((node) => node.id === n.id).practice;
        assert.equal(q.caseCount, test.indices.length);
        profiles[q.id] = {
          lesson: n.id,
          title: q.title,
          groups: q.caseCount,
          profile: q.id,
          review: test.indices,
        };
        subjects.push([q.id, q.title, '/kotlin/practice/' + q.id]);
      }
    }
    assert.equal(lessons.length, manifest.progress.lessons);
    assert.equal(Object.keys(profiles).length, manifest.progress.exercises);
    const steps = read(folder + '/paths.json').steps;
    const tasks = Object.fromEntries(
      steps
        .filter((s) => s.ref.startsWith('KJ'))
        .map((s) => ['kotlin.stage.' + s.id, manifest.tests.find((q) => q.key === s.ref).profile]),
    );
    const origins = Object.fromEntries(
      manifest.tests.flatMap((q) =>
        [q.key, q.exampleKey].map((key) => [key, profiles[q.profile].lesson]),
      ),
    );
    // The three diagnostic tasks return to examples instead of test profiles.
    for (const [key, ref] of Object.entries({ KV035: 'KEX04', KV072: 'KEX12', KV075: 'KEX12' }))
      origins[key] = origins[ref];
    for (const step of steps)
      example(language, origins[step.ref], step.path, step.id, 'kotlin.stage.' + step.id);
    for (const { lesson, title } of Object.values(profiles)) example(language, lesson, title);
    writeFileSync(
      output + '/kotlin-ids.ts',
      'export const tasks=' +
        JSON.stringify(tasks) +
        ';export const origins=' +
        JSON.stringify(origins) +
        ';export const kotlinLessonIds=' +
        JSON.stringify(lessons.map((x) => x[0])) +
        ' as const;export const kotlinProfiles=' +
        JSON.stringify(profiles) +
        ' as const;export const stageDocuments=' +
        JSON.stringify(stages) +
        ' as const;',
    );
    writeFileSync(
      output + '/kotlin-catalog.ts',
      'export const engine=' +
        JSON.stringify(manifest.engine) +
        ';export const digest=' +
        JSON.stringify(createHash('sha256').update(manifestBytes).digest('hex')) +
        ';export default ' +
        JSON.stringify(catalog) +
        ' as const;',
    );
  } else if (language === 'go') {
    const profiles = {},
      stages = [];
    for (const n of manifest.order) {
      const path = '/go/lesson/' + n.id,
        label = n.key + ' ' + n.title;
      subjects.push([n.id, label, path]);
      if (n.readCompletion) lessons.push([n.id, label, path, n.example ? 'practice' : 'reading']);
    }
    for (const q of read(folder + '/exercises.json')) {
      subjects.push([q.id, q.title, '/go/practice/' + q.id]);
      profiles[q.id] = {
        lesson: q.lesson,
        title: q.title,
        groups: q.caseCount + q.supplementCount,
        profile: q.profile,
        review: q.reviewIndices,
      };
    }
    for (const [i, path] of read(folder + '/paths.json').entries())
      for (const [j, step] of path.steps.entries()) {
        const id = 'stage.' + i + '.' + j;
        const document = step.returnTo + '.' + id;
        stages.push(document);
        example(language, step.returnTo, step.stage, id, document);
      }
    for (const { lesson, title } of Object.values(profiles)) example(language, lesson, title);
    writeFileSync(
      output + '/go-catalog.ts',
      'export default ' +
        JSON.stringify(
          manifest.order.map((n) => [n.file, n.id, n.title, n.parent, n.key, n.example]),
        ) +
        ' as const;\n',
    );
    const code = {
      goProfiles: profiles,
      stageDocuments: stages,
      goLessonIds: lessons.map((n) => n[0]),
    };
    writeFileSync(
      output + '/go-ids.ts',
      Object.entries(code)
        .map(([k, v]) => 'export const ' + k + '=' + JSON.stringify(v) + ' as const;\n')
        .join(''),
    );
    writeFileSync(
      output + '/go-manifest.ts',
      'export default ' +
        JSON.stringify(
          createHash('sha256')
            .update(readFileSync('web/public/content/go/manifest.json'))
            .digest('hex'),
        ) +
        ';\n',
    );
  } else if (language === 'csharp') {
    const profiles = {},
      stages = [],
      catalog = [];
    for (const { file, chapter } of manifest.chapters) {
      for (const n of read(folder + '/' + file).lessons) {
        const path = '/csharp/lesson/' + n.lesson;
        catalog.push([chapter, n.lesson, n.title, n.parent, n.key]);
        subjects.push([n.lesson, n.title, path]);
        if (n.progress)
          lessons.push([n.lesson, n.title, path, n.exercise ? 'practice' : 'reading']);
        if (n.exercise) {
          const { id, title, groups } = n.exercise;
          subjects.push([id, title, '/csharp/practice/' + id]);
          profiles[id] = { lesson: n.lesson, title, groups };
          example(language, n.lesson, n.example.title);
          for (const stage of n.path ?? n.project?.steps ?? []) {
            const document = n.lesson + '.' + stage.id.toLowerCase();
            stages.push(document);
            // C#'s four final tasks use the existing exercise document.
            if (!stage.exercise)
              example(language, n.lesson, stage.title ?? n.project.title, stage.id, document);
          }
        }
      }
    }
    writeFileSync(
      output + '/csharp-catalog.ts',
      'export default ' + JSON.stringify(catalog) + ' as const;\n',
    );
    writeFileSync(
      output + '/csharp-ids.ts',
      'export const csharpLessonIds=' +
        JSON.stringify(lessons.map((l) => l[0])) +
        ' as const;\nexport const csharpProfiles=' +
        JSON.stringify(profiles) +
        ' as const;\nexport const stageDocuments=' +
        JSON.stringify(stages) +
        ' as const;\n',
    );
  } else if (articleCourse) {
    for (const chunk of manifest.chunks) {
      const article = read(`${folder}/${chunk.file}`);
      for (const node of article.nodes) {
        const path = `/${language}/article/${chunk.articleSourceOrder}/${node.platformRef.id}`;
        subjects.push([node.platformRef.id, node.titleDisplay, path]);
        if (node.leaf && node.status === 'authored') {
          const example = article.examples.find((row) => row.id === node.exampleId);
          lessons.push([
            node.platformRef.id,
            node.titleDisplay,
            path,
            node.questionId
              ? 'practice'
              : example?.status === 'runnable-required'
                ? 'run'
                : 'reading',
          ]);
        }
      }
      for (const activity of article.activities.filter((row) => row.kind === 'rust-judge'))
        subjects.push([activity.id, activity.title, `/${language}/practice/${activity.id}`]);
    }
  } else {
    const exercises = read(`${folder}/exercises-1.0.0.json`);
    const practice = new Set(exercises.map((row) => row.lesson ?? row.lessonId));
    for (const node of manifest.catalog) {
      const label = title(node);
      const path = `/${language}/lesson/${node.id}`;
      if (language === 'mysql' && practice.has(node.id)) example(language, node.id, label);
      subjects.push([node.id, label, path]);
      if (node.leaf)
        lessons.push([node.id, label, path, practice.has(node.id) ? 'practice' : 'reading']);
    }
    for (const exercise of exercises) {
      const node = manifest.catalog.find(
        (row) => row.id === (exercise.lesson ?? exercise.lessonId),
      );
      assert(node, `${language}: exercise lesson exists`);
      subjects.push([
        exercise.id,
        exercise.title ?? `${title(node)} · 练习`,
        `/${language}/practice/${exercise.id}`,
      ]);
    }
  }
  assert.equal(new Set(lessons.map((row) => row[0])).size, lessons.length);
  assert.equal(new Set(subjects.map((row) => row[0])).size, subjects.length);
  assert(subjects.every(([, label]) => label.trim() && !/\bundefined\b/.test(label)));
  practiceCatalog[language] = subjects.filter(([, , path]) =>
    path.startsWith(`/${language}/practice/`),
  );
  writeFileSync(
    `${output}/${language}.ts`,
    '// Generated from the published course inputs. Teaching bodies remain in their own chunks.\n' +
      `export default ${JSON.stringify({ language, lessons, subjects })} as const;\n`,
  );
  console.log(`${language}: ${lessons.length} learning routes, ${subjects.length} titles.`);
}
assert.equal(new Set(draftLinks.map(([lang, doc]) => lang + ':' + doc)).size, draftLinks.length);
writeFileSync(
  `${output}/draft-links.ts`,
  `export const cPrograms: Record<string, readonly string[]> = ${JSON.stringify(cPrograms)};\nexport default ${JSON.stringify(draftLinks)} as const;\n`,
);
writeFileSync(
  `${output}/exercises.ts`,
  `// Generated from published course exercises.\nexport default ${JSON.stringify(practiceCatalog)} as const;\n`,
);
