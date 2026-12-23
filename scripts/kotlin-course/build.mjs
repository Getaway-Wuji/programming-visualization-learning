import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kotlinPackage, kotlinContract } from '../../shared/contracts/kotlin-execution.mjs';
export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const base = resolve(root, 'content/kotlin/course');
const read = (f) => readFileSync(resolve(base, f));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const metadata = (bytes) => ({ bytes: bytes.length, sha256: digest(bytes) });
const version = '1.1.0';
const book = {
  title: 'Kotlin从小白到大牛',
  author: '关东升',
  sha256: 'b521b29ae126d29969c44586e4f7dad2277400673ed8983ed01f17625cc8509e',
  pages: 603,
  editionNote:
    '教材环境为 Kotlin 1.1 系列。平台原创讲解和练习按 Kotlin 1.9.0 教学子集组织。参考页为指定电子版物理页。',
};
export function checkNodes(nodes) {
  assert.equal(nodes.length, 518);
  const ids = new Map(nodes.map((n) => [n.id, n]));
  assert.equal(ids.size, 518);
  const count = (k) => nodes.filter((n) => n.kind === k).length;
  assert.deepEqual(
    ['reference', 'explain', 'read-check', 'run+judge'].map(count),
    [7, 126, 373, 12],
  );
  for (const [ix, n] of nodes.entries()) {
    assert.equal(n.order, ix + 1);
    assert(n.title && n.original && n.source && n.page <= 603 && n.page >= 1);
    if (n.parent) assert(ids.get(n.parent).children.includes(n.id));
    for (const child of n.children) assert.equal(ids.get(child).parent, n.id);
    if (!n.chapter) {
      assert(!n.activity && !n.practice);
      continue;
    }
    assert(n.prerequisites.every((ref) => ids.get(ref).order < n.order));
    assert(
      n.goal &&
        n.explanation &&
        n.example.worked &&
        n.activity.answer &&
        n.activity.pitfall &&
        n.activity.hints.length === 2 &&
        n.example.worked !== n.activity.prompt,
    );
    assert.equal(n.activity.id, n.kind === 'read-check' ? n.id + '.check' : null);
    if (n.practice) {
      assert.equal(n.practice.id, n.id + '.exercise');
      assert.equal(n.demo.id, n.id + '.example');
      assert(!n.practice.starter.includes('println') && n.practice.hints.length === 2);
    }
  }
  for (const key of [
    (n) => n.example.worked,
    (n) => n.goal,
    (n) => n.explanation,
    (n) => n.activity.prompt,
    (n) => n.activity.answer,
  ])
    assert.equal(new Set(nodes.slice(7).map(key)).size, 511);
  assert.deepEqual(
    nodes.filter((n) => n.number === '21.1').map((n) => [n.page, n.navigation]),
    [
      [375, '21.1'],
      [378, '21.2'],
    ],
  );
  assert(nodes.slice(182, 185).every((n) => n.parent === 'kotlin-lesson-182'));
  assert.equal(nodes[328].navigation, '20.3');
  assert.equal(nodes[516].supplement?.id, 'kt-extra-2992');
  assert(nodes[516].explanation.includes('服务端') && nodes[517].parent === nodes[516].id);
}
export function build(wasm) {
  const binary = readFileSync(wasm);
  assert(
    WebAssembly.Module.exports(new WebAssembly.Module(binary)).some(
      (x) => x.name === 'execute_kotlin',
    ),
  );
  const bankData = readFileSync(
    resolve(root, 'shared/contracts/kotlin-profiles-' + version + '.json'),
  );
  const bank = JSON.parse(bankData);
  const files = {};
  function resource(name) {
    const data = read(name);
    files[name] = metadata(data);
    return JSON.parse(data);
  }
  const paths = resource('paths.json'),
    keys = resource('help/paths.json');
  assert.equal(paths.steps.length, 20);
  for (let i = 0; i < 4; i++)
    assert.deepEqual(
      paths.steps.slice(i * 5, i * 5 + 5).map((s) => s.level),
      ['预测', '修改', '补全', '调错', '独立迁移'],
    );
  assert.deepEqual(
    paths.steps.map((x) => x.id),
    keys.map((x) => x.id),
  );
  const nodes = [],
    items = [],
    tests = [];
  for (let chapter = 0; chapter <= 29; chapter++) {
    const path = 'chapters/' + String(chapter).padStart(2, '0') + '.json';
    for (const node of resource(path)) {
      const {
        id,
        source,
        order,
        parent,
        title,
        number,
        navigation,
        children,
        page,
        kind,
        practice,
        demo,
      } = node;
      assert.equal(node.chapter, chapter);
      nodes.push(node);
      items.push({
        id,
        source,
        order,
        parent,
        chapter,
        title,
        number,
        navigation,
        children,
        page,
        kind,
        path,
        sha256: digest(JSON.stringify(node)),
        example: demo?.id,
        exercise: practice?.id,
        check: node.activity?.id,
      });
      if (practice) {
        const { profile, source: solution } = resource(practice.solution);
        assert(
          profile === practice.id &&
            solution.length > practice.starter.length &&
            practice.caseCount === bank[profile].length,
        );
        assert.equal(practice.caseCount, ['KJ08', 'KJ10'].includes(practice.key) ? 6 : 4);
        assert.equal(practice.input, bank[profile][0].input);
        assert.equal(practice.stdout, bank[profile][0].stdout);
        tests.push({
          profile,
          key: practice.key,
          example: demo.id,
          exampleKey: demo.key,
          exampleSha256: digest(demo.source),
          examples: [0, 1, 2, 3],
          indices: bank[profile].map((_, i) => i),
          testSha256: digest(JSON.stringify(bank[profile])),
        });
      }
    }
  }
  checkNodes(nodes);
  assert.equal(tests.length, 12);
  assert.deepEqual(tests.map((t) => t.profile).sort(), Object.keys(bank).sort());
  const index = {
    packageRef: kotlinPackage,
    learningRevision: 1,
    contract: kotlinContract,
    book,
    engine: metadata(binary),
    profiles: { version, ...metadata(bankData) },
    progress: { lessons: 385, exercises: 12 },
    tests,
    items,
    files,
  };
  return Buffer.from(JSON.stringify(index, null, 2) + '\n');
}
export function verify(index = read('index.json'), load = read) {
  const parsed = JSON.parse(index);
  assert.equal(parsed.packageRef, kotlinPackage);
  for (const [path, meta] of Object.entries(parsed.files)) {
    assert(/^(chapters|help)\/[A-Za-z0-9]+\.json$|^paths\.json$/.test(path));
    assert.deepEqual(metadata(load(path)), meta, path);
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const wasm =
    process.argv[2] ||
    resolve(root, 'engine/kotlin/target/wasm32-unknown-unknown/release/c_viz_kotlin.wasm');
  const index = build(wasm);
  const target = resolve(base, 'index.json');
  if (process.argv.includes('--write-index')) writeFileSync(target, index);
  assert(existsSync(target) && index.equals(readFileSync(target)), 'index mismatch');
  verify(index);
  console.log(
    JSON.stringify({
      package: kotlinPackage,
      index: metadata(index),
      assets: Object.keys(JSON.parse(index).files).length,
    }),
  );
}
