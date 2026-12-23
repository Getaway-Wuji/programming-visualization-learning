import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { run, workspaceDir } from './process.mjs';
import { verify } from './csharp-course/verify.mjs';
import { mkdirSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs';

const target = 'target/csharp';
const remap = [
  [resolve(workspaceDir), '/project'],
  [resolve(process.env.CARGO_HOME || resolve(homedir(), '.cargo')), '/cargo'],
].flatMap(([from, to]) =>
  [...new Set([from, from.replaceAll('\\', '/')])].map(
    (path) => `--remap-path-prefix=${path}=${to}`,
  ),
);
run('cargo', [
  '+1.99.0',
  '--config',
  'target.wasm32-unknown-unknown.rustflags=' + JSON.stringify(remap),
  'build',
  '--locked',
  '--release',
  '--target',
  'wasm32-unknown-unknown',
  '--target-dir',
  target,
  '--manifest-path',
  'engine/csharp/wasm/Cargo.toml',
]);
const wasm = readFileSync(target + '/wasm32-unknown-unknown/release/csharp_edu.wasm');
for (const root of [workspaceDir, homedir()])
  if ([root, root.replaceAll('\\', '/')].some((path) => wasm.includes(path)))
    throw Error('C# binary contains a local path');
const { wasm: buildId, bank: profileSha } = verify(wasm);
const dest = 'web/public/content/csharp/';
const src = 'content/csharp/course/';
const file = 'manifest-1.0.0.json';
const manifest = JSON.parse(readFileSync(src + file));
mkdirSync(dest, { recursive: true });
for (const asset of [{ file }, ...manifest.chapters, manifest.reference, manifest.onDemand])
  copyFileSync(src + asset.file, dest + asset.file);
copyFileSync('shared/contracts/csharp-profiles-1.1.0.json', dest + 'profiles.json');
mkdirSync('web/src/generated', { recursive: true });
writeFileSync('web/src/generated/c_viz_csharp_bg.wasm', wasm);
const release = { buildId, profileSha, bytes: wasm.length };
writeFileSync(
  'web/src/generated/csharp-build.ts',
  'export default ' + JSON.stringify(release) + ' as const;\n',
);
console.log('C#', release);
