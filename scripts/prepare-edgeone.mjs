import assert from 'node:assert/strict';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { workspaceDir } from './process.mjs';

const distDir = resolve(workspaceDir, 'web/dist');
const hashFile = resolve(workspaceDir, '.artifacts/block-style-hashes.json');
const publishDir = resolve(workspaceDir, '.artifacts/edgeone-publish');
const publicDir = join(publishDir, 'public');

assert.ok(
  existsSync(distDir) && existsSync(join(distDir, 'index.html')),
  'Run product build before preparing the EdgeOne Pages bundle.',
);
assert.ok(
  existsSync(hashFile),
  'Missing .artifacts/block-style-hashes.json; run product build first.',
);

const policy = JSON.parse(readFileSync(hashFile, 'utf8'));
assert.equal(policy.version, '13.4.0');
assert.equal(policy.hashes.length, 2);
assert.ok(policy.hashes.every((hash) => /^[A-Za-z0-9+/]{43}=$/.test(hash)));

const csp = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  `style-src 'self' ${policy.hashes.map((hash) => `'sha256-${hash}'`).join(' ')}`,
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'none'",
].join('; ');

rmSync(publishDir, { recursive: true, force: true });
mkdirSync(publicDir, { recursive: true });

let fileCount = 0;
let totalBytes = 0;
let maxBytes = 0;
let maxFile = '';

function copyRawAssets(sourceDir, targetDir) {
  mkdirSync(targetDir, { recursive: true });
  for (const entry of readdirSync(sourceDir, { withFileTypes: true })) {
    const srcPath = join(sourceDir, entry.name);
    const dstPath = join(targetDir, entry.name);
    if (entry.isDirectory()) {
      copyRawAssets(srcPath, dstPath);
      continue;
    }
    const ext = extname(entry.name);
    // EdgeOne CDN handles gzip/Brotli compression at the edge; omit local precompressed duplicates.
    if (ext === '.br' || ext === '.gz') continue;
    copyFileSync(srcPath, dstPath);
    const size = statSync(dstPath).size;
    fileCount++;
    totalBytes += size;
    if (size > maxBytes) {
      maxBytes = size;
      maxFile = dstPath.slice(publicDir.length + 1).replaceAll('\\', '/');
    }
  }
}

copyRawAssets(distDir, publicDir);

assert.ok(fileCount <= 20000, `EdgeOne Pages file count limit exceeded: ${fileCount}`);
assert.ok(
  maxBytes <= 25 * 1024 * 1024,
  `EdgeOne Pages 25 MiB single-file limit exceeded: ${maxFile}`,
);

const edgeoneConfig = {
  outputDirectory: './public',
  headers: [
    {
      source: '/*',
      headers: [
        { key: 'Content-Security-Policy', value: csp },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Cache-Control', value: 'no-cache' },
      ],
    },
    {
      source: '/assets/*',
      headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
    },
    {
      source: '/assets/*.wasm',
      headers: [{ key: 'Content-Type', value: 'application/wasm' }],
    },
    {
      source: '/blockly/*',
      headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
    },
  ],
};

writeFileSync(join(publishDir, 'edgeone.json'), JSON.stringify(edgeoneConfig, null, 2) + '\n');

// Check the same directory and entry URLs the static host will serve.
const published = JSON.parse(readFileSync(join(publishDir, 'edgeone.json'), 'utf8'));
const publishedRoot = resolve(publishDir, published.outputDirectory);
assert.equal(publishedRoot, publicDir);
const html = readFileSync(join(publishedRoot, 'index.html'), 'utf8');
const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/gu)].map((match) => match[1]);
assert.ok(
  assets.some((asset) => asset.endsWith('.js')),
  'Missing application entry script',
);
for (const asset of assets) assert.ok(statSync(join(publishedRoot, asset)).isFile(), asset);

const globalHeaders = published.headers.find((rule) => rule.source === '/*')?.headers;
assert.equal(globalHeaders?.find(({ key }) => key === 'Content-Security-Policy')?.value, csp);
const mediaPath = join('blockly', policy.version, 'media');
const sourceMedia = join(workspaceDir, 'web/public', mediaPath);
const publishedMedia = join(publishedRoot, mediaPath);
for (const name of readdirSync(sourceMedia)) {
  assert.ok(
    readFileSync(join(publishedMedia, name)).equals(readFileSync(join(sourceMedia, name))),
    name,
  );
}

const wasmHeader = published.headers.find((rule) => rule.source === '/assets/*.wasm');
assert.ok(
  wasmHeader?.headers.some(
    ({ key, value }) => key === 'Content-Type' && value === 'application/wasm',
  ),
);
const assetsDir = join(publishedRoot, 'assets');
const wasmFiles = readdirSync(assetsDir).filter((name) => name.endsWith('.wasm'));
const engines = [
  ['wasm', 'c_viz_wasm_bg-'],
  ['algorithm', 'c_viz_algorithm_bg-'],
  ['memory', 'c_viz_memory_bg-'],
  ['advanced', 'c_viz_advanced_bg-'],
  ['practice', 'c_viz_practice_bg-'],
  ['c6', 'c_viz_c6_bg-'],
  ['python3', 'c_viz_python3_bg-'],
  ['java', 'c_viz_java_bg-'],
  ['cpp_course', 'c_viz_cpp_course_bg-'],
  ['rust2018', 'c_viz_rust2018_bg-'],
  ['mysql', 'c_viz_mysql_bg-'],
  ['csharp', 'c_viz_csharp_bg-'],
  ['go', 'go_bg-'],
  ['kotlin', 'kotlin-'],
];
assert.equal(
  wasmFiles.length,
  engines.length,
  `Expected ${engines.length} published WASM files, found ${wasmFiles.length}`,
);
for (const [engine, prefix] of engines) {
  const files = wasmFiles.filter((name) => name.startsWith(prefix));
  assert.equal(files.length, 1, `Expected one published WASM for ${engine}`);
  assert.ok(
    WebAssembly.validate(readFileSync(join(assetsDir, files[0]))),
    `Invalid WASM for ${engine}`,
  );
}

console.log(
  `EdgeOne Pages bundle prepared at .artifacts/edgeone-publish (${fileCount} files, ${(totalBytes / 1024 / 1024).toFixed(2)} MiB, max ${(maxBytes / 1024 / 1024).toFixed(2)} MiB: ${maxFile}).`,
);
