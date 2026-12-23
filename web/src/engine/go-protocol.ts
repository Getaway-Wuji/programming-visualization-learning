import { GoPlayer, same, verify, type GoReplay } from './go-player';
import { build } from '../generated/go/build';
export const goProtocol = {
  version: '1.0.0',
  language: 'go',
  edition: '1.22',
  intBits: 32,
} as const;
export type GoIdentity = {
  sourceRevision: string;
  inputRevision: string;
  course: string;
  route: string;
  epoch: number;
  clearGeneration: string;
};
export type GoRequest = typeof goProtocol & {
  runId: string;
  sourceRevision: string;
  operation: 'analyze' | 'execute' | 'judge';
  source: string;
  input?: string;
  profile?: string;
  reviewCase?: number;
};
type Range = { start: number; end: number; line: number; column: number };
export type GoDiagnostic = {
  range: Range | null;
  nodeId: number | null;
  code: string;
  phase: string;
  hint: string;
  message: string;
};
export type GoCase = {
  index: number;
  status: string;
  stdout: string;
  consumedBytes: number;
  diagnostic: GoDiagnostic | null;
  features: string[];
  matched: boolean;
};
export type GoResult = Omit<GoRequest, 'source' | 'input' | 'profile' | 'reviewCase'> & {
  sourceSha256: string;
  buildId: string;
  status: 'completed' | 'error' | 'limited';
  diagnostic: GoDiagnostic | null;
  nodeMap: {
    id: number;
    kind: string;
    range: [number, number];
    parent: number;
    type: string;
    mappable: boolean;
    reason: string | null;
  }[];
  analysis: { mappable: boolean; reason: string | null } | null;
  judgement: {
    profile: string;
    complete: boolean;
    passed: boolean;
    cases: GoCase[];
    supplement: GoCase[];
    reviewCase: number;
    missing: string[];
  } | null;
  usage: Record<string, number>;
  replay: GoReplay | null;
};
const encoder = new TextEncoder();
export const encode = (s: string) => encoder.encode(s);
export async function hash(b: Uint8Array<ArrayBuffer>) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('');
}
export function bytes(r: GoRequest) {
  if (/[\uD800-\uDFFF]/u.test(r.source) || /[\uD800-\uDFFF]/u.test(r.input ?? ''))
    throw Error('E_PROTOCOL_INVALID');
  if (encode(r.source).length > 32768) throw Error('E_SOURCE_LIMIT');
  if (encode(r.input ?? '').length > 256) throw Error('E_INPUT_LIMIT');
  const data = encode(JSON.stringify(r));
  if (data.length > 65536) throw Error('E_REQUEST_LIMIT');
  return data;
}
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
export function goEditorRange(source: string, r: Range) {
  const b = encode(source);
  verify(
    Number.isInteger(r.start) &&
      Number.isInteger(r.end) &&
      0 <= r.start &&
      r.start <= r.end &&
      r.end <= b.length,
  );
  const before = decoder.decode(b.subarray(0, r.start)),
    text = decoder.decode(b.subarray(r.start, r.end)),
    lines = before.split('\n'),
    tail = lines.at(-1)!;
  verify(lines.length === r.line && Array.from(tail).length + 1 === r.column);
  return {
    line: r.line,
    column: tail.length + 1,
    start: before.length,
    end: before.length + text.length,
    text,
  };
}
export async function validate(r: GoRequest, result: GoResult, pages: number) {
  for (const k of [
    'language',
    'edition',
    'version',
    'intBits',
    'operation',
    'sourceRevision',
    'runId',
  ] as const)
    verify(r[k] === result[k]);
  const b = encode(r.source),
    u = result.usage;
  verify(
    result.buildId === build.buildId &&
      (await hash(b)) === result.sourceSha256 &&
      ['completed', 'error', 'limited'].includes(result.status),
  );
  verify(
    pages > 0 &&
      pages <= 2048 &&
      u.wasmPages > 0 &&
      u.wasmPages <= pages &&
      u.sourceBytes === b.length &&
      u.requestBytes === bytes(r).length &&
      u.steps <= 20000 &&
      u.objects <= 4096 &&
      u.outputBytes <= 16384 &&
      u.traceBytes <= 16777216 &&
      u.fuel <= 1000000 &&
      u.peakLiveBytes <= 1048576 &&
      u.maxFrames <= 32 &&
      u.maxDepth <= 256,
  );
  const positions = new Map<number, number[]>();
  for (const n of result.nodeMap) {
    const [a, z] = n.range;
    verify(
      n.id === positions.size + 1 &&
        n.parent <= result.nodeMap.length &&
        (n.parent === 0 || n.parent > n.id) &&
        a >= 0 &&
        a < z &&
        z <= b.length &&
        (b[a] & 192) !== 128 &&
        (b[z] & 192) !== 128,
    );
    positions.set(n.id, n.range);
  }
  const diag = (d: GoDiagnostic) => {
    verify(d.range && d.message && d.hint && d.code.startsWith('E_'));
    goEditorRange(r.source, d.range);
    if (d.nodeId != null) verify(positions.has(d.nodeId));
  };
  if (result.diagnostic) diag(result.diagnostic);
  verify((result.status === 'completed') === (result.diagnostic === null));
  const j = result.judgement,
    t = result.replay;
  if (r.operation === 'analyze' || !result.analysis) verify(!t && !j);
  else if (r.operation === 'judge') {
    verify(
      j &&
        j.profile === r.profile &&
        j.reviewCase === r.reviewCase &&
        j.complete === (result.status === 'completed'),
    );
    const items = j.cases.concat(j.supplement);
    verify(j.cases.length <= 4 && items.length <= (j.profile === 'go-ms-2-2.judge.v1' ? 5 : 4));
    if (j.complete)
      verify(j.cases.length === 4 && items.length === (j.profile === 'go-ms-2-2.judge.v1' ? 5 : 4));
    items.forEach((x, i) => {
      verify(
        x.index === i &&
          x.consumedBytes >= 0 &&
          x.consumedBytes <= 256 &&
          (!x.matched || x.status === 'completed'),
      );
      if (x.diagnostic) diag(x.diagnostic);
    });
    verify(j.passed === (j.complete && items.every((x) => x.matched) && !j.missing.length));
    const picked = j.cases[j.reviewCase];
    verify(!!picked === !!t);
    if (t)
      verify(
        t.terminal.inputCursor === picked.consumedBytes &&
          decoder.decode(Uint8Array.from(t.terminal.outputBytes)) === picked.stdout,
      );
  } else {
    verify(
      !j &&
        t &&
        same(t.initial.inputBytes, Array.from(encode(r.input!))) &&
        t.steps.length === u.steps &&
        u.outputBytes === t.terminal.outputBytes.length,
    );
  }
  return t ? new GoPlayer(t, positions) : null;
}
export { same, verify };
