import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const root = fileURLToPath(new URL('../../', import.meta.url));
const prefix = 'content/csharp/course/';
export const sha = (data) => createHash('sha256').update(data).digest('hex');
const load = (file) => readFileSync(join(root, file));
export function canonical(data) {
  const value = JSON.parse(data.toString('utf8'));
  assert.equal(
    data.toString('utf8'),
    JSON.stringify(value, null, 2) + '\n',
    'not canonical or duplicate keys',
  );
  return value;
}
export function verify(wasm, read = load) {
  const bytes = read(prefix + 'manifest-1.0.0.json');
  const manifest = canonical(bytes);
  const profiles = read('shared/contracts/csharp-profiles-1.1.0.json');
  const bank = canonical(profiles);
  const fixtures = JSON.parse(read('tests/fixtures/csharp/pairs-1.1.0.json'));
  assert.equal(manifest.packageRef, 'content.csharp.book@1.0.0');
  assert.equal(manifest.version, '1.0.1');
  assert.equal(manifest.buildId, sha(wasm));
  assert.equal(manifest.profileSha256, sha(profiles));
  assert.equal(manifest.judgeVersion, bank.version);
  assert.equal(manifest.chapters.length, 15);
  const files = [];
  function part(desc) {
    assert(/^(chapter-\d\d|reference|on-demand)-1\.0\.0\.json$/.test(desc.file));
    const input = read(prefix + desc.file);
    assert.equal(sha(input), desc.sha256);
    assert.equal(input.length, desc.bytes);
    const result = canonical(input);
    for (const field of [
      'buildId',
      'sourceSha256',
      'profileSha256',
      'packageRef',
      'language',
      'edition',
      'version',
      'judgeVersion',
    ])
      assert.equal(result[field], manifest[field]);
    files.push(desc.file);
    return result;
  }
  const answers = part(manifest.onDemand).answers;
  const ref = part(manifest.reference).reference;
  assert.equal(ref.lesson, 'csharp-ref');
  assert(!ref.progress && ref.mode === 'reference');
  const nodes = manifest.chapters.flatMap((desc, i) => {
    const chunk = part(desc);
    assert.equal(desc.chapter, i + 1);
    assert.equal(chunk.chapter, i + 1);
    assert.equal(chunk.lessons.length, desc.count);
    assert.deepEqual(chunk.tests, desc.tests);
    return chunk.lessons;
  });
  assert.equal(new Set(files).size, 17);
  assert.equal(nodes.length, 235);
  for (const key of [
    'key',
    'lesson',
    'sourceId',
    'objective',
    'principle',
    'walkthrough',
    'misconception',
  ])
    assert.equal(new Set(nodes.map((n) => n[key])).size, nodes.length, key);
  const need = new Set(),
    lookup = new Map(nodes.map((n) => [n.key, n]));
  function help(id) {
    assert(!need.has(id));
    need.add(id);
    const entry = answers[id];
    assert(
      entry.explanation &&
        entry.hints.length === 3 &&
        new Set(entry.hints).size === 3 &&
        entry.hints.every((s) => s.trim().length >= 3),
    );
    return entry;
  }
  for (const [i, n] of nodes.entries()) {
    assert.equal(n.order, i + 1);
    assert(
      n.objective.length >= 4 &&
        n.principle.length >= 18 &&
        n.walkthrough.length >= 15 &&
        n.misconception.length >= 8,
    );
    assert(!JSON.stringify(n).includes('"reference":'));
    assert.equal(n.prerequisite, n.parent);
    if (n.parent) assert(lookup.get(n.parent).children.includes(n.key));
    assert.equal(n.progress, n.mode !== 'guide');
    if (n.mode === 'guide') {
      assert.deepEqual(
        n.children,
        nodes.filter((x) => x.parent === n.key).map((x) => x.key),
      );
      assert(n.route);
    } else if (n.mode === 'self-check') {
      assert(n.activity.question.endsWith('？'));
      help(n.activity.id);
    } else {
      const pair = fixtures.find((x) => x.key === n.key),
        j = n.exercise,
        e = n.example;
      assert(j.operations && j.policy && j.inputRule && j.outputRule);
      assert.equal(e.source, pair.example.source);
      assert.equal(j.starter, pair.judge.starter);
      assert.equal(help(j.id).reference, pair.judge.reference);
      assert.deepEqual(bank.profiles[j.id].cases, pair.judge.cases);
      assert.equal(j.groups, pair.judge.cases.length);
      for (const a of n.path ?? n.project?.steps ?? []) {
        assert(a.starter && a.task && help(a.id).expected);
      }
    }
  }
  assert.equal(nodes.filter((n) => n.progress).length, 179);
  assert.equal(nodes.filter((n) => n.activity).length, 167);
  assert.equal(need.size, 199);
  assert.deepEqual([...need].sort(), Object.keys(answers).sort());
  return {
    manifest: sha(bytes),
    wasm: sha(wasm),
    bank: sha(profiles),
    files,
    nodes: nodes.length,
    help: need.size,
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log(verify(readFileSync(process.argv[2])));
