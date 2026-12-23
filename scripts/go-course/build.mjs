import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const load = (file) => readFileSync(join(root, file));
const parse = (b) => JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(b));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const indexFiles = [
  ...Array.from({ length: 9 }, (_, i) => 'chapter-' + (i + 1) + '.json'),
  'appendices.json',
];
const names = ['catalog.json', ...indexFiles, 'exercises.json', 'solutions.json', 'paths.json'];
const source = '50755c0f81e859c58143ebfd7c253a90103d8edcb4f05b9bf2b084c069115612';
const locked = 'c0ca25967a8b45b6216181b98379ffd27abeb11bc0c2815f46c8c196036e74f6';
export function inputs() {
  return Object.fromEntries(names.map((name) => [name, parse(load('content/go/course/' + name))]));
}
function distinct(rows, getter) {
  assert.equal(new Set(rows.map(getter)).size, rows.length);
}
function text(s, min) {
  assert(typeof s === 'string' && s.trim().length >= min && !/TODO|待补|待27|占位文本|�/.test(s));
}
export function check(data) {
  const catalog = data['catalog.json'],
    nodes = catalog.order;
  const rows = indexFiles.flatMap((name) => data[name]);
  const ids = new Map(nodes.map((n) => [n.id, n]));
  assert.equal(catalog.id, 'content.go.ms-cn');
  assert.equal(catalog.sourceSha256, source);
  assert.equal(catalog.version, '1.0.0');
  assert.equal(catalog.language, 'go');
  assert.equal(catalog.edition, '1.22');
  assert.equal(catalog.intBits, 32);
  assert.equal(nodes.length, 172);
  assert.equal(rows.length, 172);
  for (const k of ['key', 'sourceId', 'id', 'order']) distinct(nodes, (n) => n[k]);
  assert.equal(
    digest(JSON.stringify(nodes)),
    locked,
    'source order, labels, identity and parent links',
  );
  assert.equal(nodes.filter((x) => x.origin === 'printed+bookmark+body').length, 130);
  assert.equal(nodes.filter((x) => x.readCompletion).length, 120);
  for (const f of [
    (x) => x.explanation,
    (x) => x.walkthrough.prompt,
    (x) => x.walkthrough.result,
    (x) => x.misconception,
    (x) => x.hints[0],
    (x) => x.hints[1],
  ])
    distinct(rows, f);
  const exercises = data['exercises.json'],
    solutions = data['solutions.json'];
  const profiles = parse(load('shared/contracts/go-profiles.json'));
  const tests = parse(load('tests/fixtures/go/examples.json')),
    answers = parse(load('tests/fixtures/go/judges.json'));
  const items = rows.flatMap((r) => r.originItems);
  distinct(items, (x) => x.id);
  assert.equal(items.length, 95);
  assert.equal(items.filter((x) => x.kind === 'bookExercise').length, 26);
  assert.equal(exercises.length, 14);
  assert.equal(solutions.length, 14);
  assert.equal(profiles.length, 14);
  let runs = 0,
    read = 0,
    chapter = 0,
    reference = 0;
  rows.forEach((r, i) => {
    const n = nodes[i];
    for (const k of ['key', 'sourceId', 'id', 'parent', 'title', 'mode', 'order'])
      assert.equal(r[k], n[k]);
    assert(data[n.file].includes(r));
    assert.equal(r.order, i + 1);
    assert(!n.parent || ids.get(n.parent).order < r.order);
    assert(!r.prerequisite.lesson || ids.get(r.prerequisite.lesson).order < r.order);
    text(r.goal, 4);
    text(r.explanation, 32);
    text(r.misconception, 10);
    text(r.prerequisite.topic, 1);
    text(r.walkthrough.prompt, 12);
    text(r.walkthrough.result, 16);
    assert.equal(r.hints.length, 3);
    r.hints.forEach((s) => text(s, 5));
    r.originItems.forEach((x) => {
      assert(x.id.startsWith(r.key + '-'));
      assert.equal(x.execution, 'reading');
    });
    assert.equal(r.activity.id, n.activity);
    if (r.mode === '执行示例+独立判题') {
      const e = r.example,
        a = exercises[runs],
        s = solutions[runs],
        p = profiles[runs],
        fixture = answers[runs],
        ex = tests[runs++];
      assert.equal(e.id, n.example);
      assert.equal(e.language, 'go');
      assert.equal(e.operation, 'execute');
      assert(e.extension);
      assert.equal(ex.node, n.key);
      assert.equal(e.id, ex.id);
      assert.equal(e.source, ex.source);
      assert.deepEqual(e.cases, ex.cases);
      assert.equal(e.cases.length, 4);
      assert.equal(a.lesson, r.id);
      assert.equal(a.id, n.activity);
      assert.equal(a.language, 'go');
      assert.equal(a.id, p.id);
      assert.equal(a.id, s.id);
      assert.equal(a.profile, p.profile);
      assert.equal(a.profile, r.activity.profile);
      assert.equal(a.profile, r.id + '.judge.v1');
      assert.equal(a.starter, fixture.starter);
      assert.equal(a.prompt, fixture.prompt);
      assert.equal(s.source, fixture.reference);
      assert(s.onlyOnRequest && !s.countsAsIndependent);
      assert(
        !Object.hasOwn(a, 'source') &&
          !Object.hasOwn(a, 'reference') &&
          !a.starter.includes('fmt.Scan('),
      );
      assert.deepEqual(p.cases, fixture.cases);
      assert.deepEqual(a.samples, p.cases.slice(0, 3));
      assert.equal(p.cases.length, 4);
      assert.equal(p.supplement.length, a.supplementCount);
      assert.deepEqual(
        p.supplement,
        a.id === 'go.q02' ? [{ index: 4, input: '49', stdout: 'false\n', consumeAll: true }] : [],
      );
    } else {
      assert.equal(r.example, null);
      text(r.activity.task, 5);
      text(r.activity.answer, 6);
      assert.notEqual(r.activity.answer, r.activity.task);
      if (r.mode === '阅读自检') {
        read++;
        assert(
          n.readCompletion && r.activity.kind === 'explain' && r.activity.id === r.id + '.read',
        );
        assert.notEqual(r.goal, r.activity.answer);
      } else {
        assert(!n.readCompletion && !n.activity);
        if (r.mode === '参考') reference++;
        else {
          assert.equal(r.mode, '讲解');
          chapter++;
        }
      }
    }
  });
  assert.deepEqual([runs, read, chapter, reference], [14, 106, 49, 3]);
  const paths = data['paths.json'];
  assert.equal(paths.length, 4);
  distinct(paths, (x) => x.title);
  const anchors = new Set([...tests, ...answers].map((x) => x.id));
  const vectors = parse(load('tests/fixtures/go/vectors.json'));
  for (const p of paths) {
    assert.deepEqual(
      p.steps.map((x) => x.stage),
      ['预测', '修改', '补全', '调错', '独立迁移'],
    );
    for (const x of p.steps) {
      assert(ids.has(x.returnTo) && x.award === false && x.answerVisibility === 'afterAttempt');
      text(x.task, 6);
      text(x.check, 5);
      text(x.evidence, 5);
      if (x.anchor === 'go.e14' && x.stage === '补全') assert(x.scaffold.includes('func fast('));
      if (x.anchor === 'go.q14' && x.stage === '补全') assert(x.scaffold.includes('func stats('));
      if (x.probe) {
        const v = vectors.find((v) => v.id === x.anchor);
        for (const k of ['source', 'input', 'status', 'stdout']) assert.equal(x.probe[k], v[k]);
        assert.equal(x.probe.code, v.diagnostic);
      } else assert(anchors.has(x.anchor) || x.starter === exercises.at(-1).starter);
    }
  }
  assert(!/\.artifacts|[A-Z]:\\\\|参考教材\/|本机路径/.test(JSON.stringify(data)));
}
export function bundle(data = inputs()) {
  check(data);
  const assets = names.map((path) => {
    const bytes = Buffer.from(JSON.stringify(data[path]));
    return { path, bytes: bytes.length, sha256: digest(bytes) };
  });
  const wasm = load('web/src/generated/go/go_bg.wasm');
  const engineBuild = parse(
    Buffer.from(
      load('web/src/generated/go/build.ts')
        .toString()
        .replace(/^export const build = /, '')
        .replace(/ as const;\s*$/, ''),
    ),
  );
  assert.equal(engineBuild.wasmBytes, wasm.length);
  assert.equal(engineBuild.wasmSha256, digest(wasm));
  assert.equal(engineBuild.profilesSha256, digest(load('shared/contracts/go-profiles.json')));
  const manifest = {
    ...data['catalog.json'],
    engineBuild,
    profilesSha256: engineBuild.profilesSha256,
    assets,
  };
  return { manifest, data };
}
export function audit(dir, expected = bundle()) {
  const manifest = parse(readFileSync(join(dir, 'manifest.json')));
  assert.deepEqual(manifest, expected.manifest);
  for (const a of manifest.assets) {
    const bytes = readFileSync(join(dir, a.path));
    assert.equal(bytes.length, a.bytes);
    assert.equal(digest(bytes), a.sha256);
    assert.deepEqual(parse(bytes), expected.data[a.path]);
  }
  return manifest;
}
export function publishLocal(dir) {
  const pack = bundle();
  mkdirSync(dir, { recursive: true });
  for (const path of names) writeFileSync(join(dir, path), JSON.stringify(pack.data[path]));
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(pack.manifest));
  return audit(dir, pack);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert(process.argv[2], 'Supply an isolated course output directory');
  const m = publishLocal(resolve(process.argv[2]));
  console.log(
    JSON.stringify({
      id: m.id,
      nodes: m.order.length,
      assets: m.assets.length,
      engine: m.engineBuild,
    }),
  );
}
