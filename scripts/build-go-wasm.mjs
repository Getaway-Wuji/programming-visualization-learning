import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const root = fileURLToPath(new URL('../', import.meta.url));
const host = resolve(process.argv[2] || root);
const target = resolve(process.env.CARGO_TARGET_DIR || join(root, 'target/go'));
const gen = join(root, 'web/src/generated/go');
const args = ['-C', 'link-arg=--max-memory=134217728', '-C', 'link-arg=-zstack-size=8388608'];
for (const [from, to] of [
  [root, '/go'],
  [process.env.CARGO_HOME || join(homedir(), '.cargo'), '/cargo'],
]) {
  for (const prefix of new Set([resolve(from), resolve(from).replaceAll('\\', '/')]))
    args.push('--remap-path-prefix=' + prefix + '=' + to);
}
const run = (file, argv) =>
  execFileSync(file, argv, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: args.join('\x1f') },
  });
run('cargo', [
  '+1.99.0',
  'build',
  '--locked',
  ...(process.argv.includes('--offline') ? ['--offline'] : []),
  '--manifest-path',
  'engine/go/Cargo.toml',
  '--target-dir',
  target,
  '--target',
  'wasm32-unknown-unknown',
  '--release',
]);
mkdirSync(gen, { recursive: true });
run(
  join(host, '.tools/wasm-bindgen/bin/wasm-bindgen' + (process.platform === 'win32' ? '.exe' : '')),
  [
    '--target',
    'web',
    '--out-dir',
    gen,
    '--out-name',
    'go',
    join(target, 'wasm32-unknown-unknown/release/c_viz_go.wasm'),
  ],
);
const bytes = readFileSync(join(gen, 'go_bg.wasm'));
const { inspectWasm } = await import('node:url').then(
  ({ pathToFileURL }) => import(pathToFileURL(join(host, 'scripts/wasm-inspect.mjs'))),
);
for (const base of [root, homedir()])
  for (const path of [base, base.replaceAll('\\', '/')])
    assert(!bytes.includes(path), 'local path in Go module');
const info = inspectWasm(bytes);
assert.equal(info.memories.length, 1);
assert.equal(info.memories[0].maximum, 2048);
assert.equal(info.memories[0].shared, false);
assert(!info.imports.some((x) => /wasi|thread|socket|proc_/i.test(x.module + x.name)));
const hash = (x) => createHash('sha256').update(x).digest('hex');
const build = {
  buildId: 'go-1.22-i32-1.0.0',
  wasmBytes: bytes.length,
  wasmSha256: hash(bytes),
  profilesSha256: hash(readFileSync(join(root, 'shared/contracts/go-profiles.json'))),
  maxPages: 2048,
};
writeFileSync(
  join(gen, 'build.ts'),
  'export const build = ' + JSON.stringify(build) + ' as const;\n',
);
console.log(JSON.stringify({ build, info }));
