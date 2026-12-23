import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, realpathSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { homedir } from 'node:os';
import assert from 'node:assert/strict';
import { root } from './build.mjs';
let repo = root;
while (!existsSync(resolve(repo, 'engine/core/src/codec.rs'))) {
  assert.notEqual(repo, dirname(repo), 'missing shared engine');
  repo = dirname(repo);
}
const { inspectWasm } = await import(pathToFileURL(resolve(repo, 'scripts/wasm-inspect.mjs')));
const pkg = resolve(root, 'engine/kotlin');
const remap = [];
const inputs = [];
for (const [path, dest] of [
  [repo, '/project'],
  [resolve(process.env.CARGO_HOME || resolve(homedir(), '.cargo')), '/cargo'],
]) {
  for (const raw of new Set([path, realpathSync(path)])) {
    for (const name of new Set([raw, raw.replaceAll('\\', '/')])) {
      inputs.push(name);
      remap.push('--remap-path-prefix=' + name + '=' + dest);
    }
  }
}
const target = process.argv.includes('--clean-check') ? 'target/verify' : 'target';
const args = [
  '+1.99.0',
  '--config',
  'target.wasm32-unknown-unknown.rustflags=' + JSON.stringify(remap),
  'build',
  '--locked',
  '--release',
  '--target-dir',
  target,
  '--target',
  'wasm32-unknown-unknown',
];
if (process.argv.includes('--offline')) args.push('--offline');
const result = spawnSync('cargo', args, { cwd: pkg, stdio: 'inherit', windowsHide: true });
assert.equal(result.status, 0);
const binary = readFileSync(
  resolve(pkg, target, 'wasm32-unknown-unknown/release/c_viz_kotlin.wasm'),
);
for (const path of inputs) assert(!binary.includes(path), 'compiler path retained');
assert(!binary.includes('.artifacts'));
const info = inspectWasm(binary);
assert.equal(info.memories.length, 1);
assert.equal(info.memories[0].maximum, 2048);
assert.equal(info.memories[0].shared, false);
assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(binary)), [
  { module: 'env', name: 'now', kind: 'function' },
]);
if (target !== 'target')
  assert(
    binary.equals(
      readFileSync(resolve(pkg, 'target/wasm32-unknown-unknown/release/c_viz_kotlin.wasm')),
    ),
  );
console.log(
  JSON.stringify({
    wasmBytes: binary.length,
    wasmSha256: createHash('sha256').update(binary).digest('hex'),
    target,
    memory: info.memories,
    paths: 'remapped',
  }),
);
