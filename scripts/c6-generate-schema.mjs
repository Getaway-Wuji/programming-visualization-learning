// Build-time Ajv compilation; the browser loads static code and never compiles schemas.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import Ajv2020 from 'ajv/dist/2020.js';
import standaloneCode from 'ajv/dist/standalone/index.js';
const source = new URL('../shared/contracts/21.2-C6执行与判题.schema.json', import.meta.url);
const schema = JSON.parse(readFileSync(source, 'utf8').replace(/^\uFEFF/, ''));
// These object alternatives are disjoint by required string constants. Compile
// the same oneOf as two dispatches so a long trace need not construct errors
// for seven impossible alternatives at every atom. Keep every original leaf.
const change = schema.$defs.trace.properties.steps.items.properties.changes.items;
const records = change.oneOf.filter((arm) => arm.properties.op.const === 'record');
const others = change.oneOf.filter((arm) => arm.properties.op.const !== 'record');
for (const arm of change.oneOf) {
  if (
    arm.type !== 'object' ||
    !arm.required.includes('op') ||
    typeof arm.properties.op.const !== 'string' ||
    (arm.properties.op.const === 'record' &&
      (!arm.required.includes('table') || typeof arm.properties.table.const !== 'string'))
  ) {
    throw new Error('C6 change schema requires a new dispatch review');
  }
}
// Ajv only dispatches objects. Non-objects must still fail the union.
change.type = 'object';
change.discriminator = { propertyName: 'op' };
change.oneOf = [
  ...others,
  {
    type: 'object',
    required: ['op', 'table'],
    properties: { op: { const: 'record' } },
    discriminator: { propertyName: 'table' },
    oneOf: records,
  },
];
// The same closed shapes appear on both sides of a transition. Compile
// each pair once, so Ajv can reuse the validators across a 20k-step trace.
// Keep null first for the usually empty return slot. No union arm is removed.
for (const { properties } of [...records, ...others]) {
  const { before, after, op, table } = properties;
  if (!before || JSON.stringify(before) !== JSON.stringify(after)) continue;
  if (op.const === 'control') {
    const alternatives = before.properties.returnValue.anyOf;
    const at = alternatives.findIndex((s) => s.type === 'null');
    if (at > 0) alternatives.unshift(...alternatives.splice(at, 1));
  }
  const key = 'transition_' + (table?.const ?? op.const);
  if (Object.hasOwn(schema.$defs, key)) throw new Error('Duplicate C6 transition key');
  schema.$defs[key] = before;
  properties.before = properties.after = { $ref: '#/$defs/' + key };
}
const ajv = new Ajv2020({
  strict: false,
  discriminator: true,
  allErrors: false,
  inlineRefs: false,
  code: { source: true, esm: true },
});
ajv.addSchema(schema, 'c6');
const names = {};
for (const name of ['request', 'result', 'judgeRequest', 'judgeResult']) {
  const id = `c6-${name}`;
  ajv.addSchema({ $ref: `c6#/$defs/${name}` }, id);
  names[name] = id;
}
const editSchema = JSON.parse(
  readFileSync(new URL('../shared/contracts/21.3-C6编辑映射.schema.json', import.meta.url), 'utf8'),
);
ajv.addSchema(editSchema, 'c6-edit');
for (const name of ['editRequest', 'editResult']) {
  const id = `c6-${name}`;
  ajv.addSchema({ $ref: `c6-edit#/$defs/${name}` }, id);
  names[name] = id;
}
const folder = new URL('../web/src/generated/c6/', import.meta.url);
mkdirSync(folder, { recursive: true });
const rawCode = standaloneCode(ajv, names);
// Ajv's standalone ESM output still emits this single static CJS runtime reference.
// Bind it through a static ESM import so the same validator works in browser and Node QA.
const code = `import ucs2length from 'ajv/dist/runtime/ucs2length.js';\n${rawCode.replaceAll('require("ajv/dist/runtime/ucs2length").default', 'ucs2length.default ?? ucs2length')}`;
writeFileSync(new URL('schema.mjs', folder), code);
writeFileSync(
  new URL('schema.d.mts', folder),
  Object.keys(names)
    .map((name) => `export function ${name}(value: unknown): boolean;`)
    .join('\n') + '\n',
);
writeFileSync(
  new URL('diagnostic-codes.ts', folder),
  `// Exact frozen DIAG1.4 vocabulary.\nexport const c6DiagnosticCodes=${JSON.stringify(schema.$defs.result.properties.terminal.properties.code.anyOf[0].enum)} as const;\n`,
);
const catalog = JSON.parse(
  readFileSync(new URL('../engine/c6/resources/judges-1.0.0.json', import.meta.url), 'utf8'),
);
const domains = catalog.profiles.map((p) => ({
  id: p.ref.id,
  targets: p.semanticTargets,
  cases: p.testDomain.map((c) => ({
    inputBytes: Buffer.byteLength(c.stdin),
    outputSha256: createHash('sha256').update(c.expectedStdout).digest('hex'),
    guard: c.observationRule.startsWith('actual-zero-guard')
      ? 'guard.zero'
      : c.observationRule.startsWith('actual-getchar-EOF')
        ? 'guard.eof'
        : c.observationRule.startsWith('actual-scanf-return')
          ? 'guard.scan-failure'
          : c.observationRule.startsWith('actual-invalid-index')
            ? 'guard.invalid-index'
            : c.observationRule.startsWith('actual-base-case')
              ? 'guard.recursion-base'
              : null,
  })),
}));
writeFileSync(
  new URL('judge-domains.ts', folder),
  `// Frozen profile metadata and expected-output hashes. No C implementation.\nexport const judgeDomains=${JSON.stringify(domains)} as const;\n`,
);
console.log(`C6 static validators: ${code.length} characters`);
