import {
  ensure,
  same,
  verifyReplay,
  events,
  type Range,
  type Replay,
  type Diagnostic,
} from './kotlin-player.js';
import cases from '../../../shared/contracts/kotlin-profiles-1.1.0.json' with { type: 'json' };
import { kotlinContract } from '../../../shared/contracts/kotlin-execution.mjs';
export type Operation =
  | { operation: 'execute'; input: string }
  | { operation: 'analyze' }
  | { operation: 'judge'; profile: string; reviewCase: number };
export type Request = Operation &
  typeof kotlinContract & { runId: string; source: string; sourceRevision: string };
export type Identity = {
  runId: string;
  sourceRevision: string;
  wireHash: string;
  sourceSha256: string;
};
type Usage = {
  steps: number;
  output: number;
  objects: number;
  fuel: number;
  peak: number;
  traceBytes: number;
};
type Row = {
  index: number;
  status: string;
  stdout: string;
  inputCursor: number;
  events: string[];
  passed: boolean;
  usage: Usage;
  diagnostic: Diagnostic | null;
};
export type NodeInfo = { id: number; parentId: number | null; kind: string; byteRange: Range };
export type Response = typeof kotlinContract & {
  identity: Identity;
  buildId: string;
  operation: string;
  analysis: { status: string; reason: string };
  nodeMap: NodeInfo[];
  usage: Usage & { requestBytes: number; resultBytes: number; elapsedMicros: number };
  status: string;
  diagnostic: Diagnostic | null;
  judgement: {
    profile: string;
    reviewCase: number;
    cases: Row[];
    passed: boolean;
    unrun: number[];
  } | null;
  replay: Replay | null;
};
export const encoder = new TextEncoder();
export async function sha(bytes: Uint8Array<ArrayBuffer>) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}
export function wire(q: Request) {
  return encoder.encode(JSON.stringify(q, Object.keys(q).sort()));
}
export function position(source: string, r: Range) {
  const bytes = encoder.encode(source);
  const start = new TextDecoder('utf8', { fatal: true }).decode(bytes.slice(0, r.start));
  const lines = start.split(/\r\n|\r|\n/);
  return {
    line: lines.length,
    column: lines.at(-1)!.length + 1,
    text: new TextDecoder('utf8', { fatal: true }).decode(bytes.slice(r.start, r.end)),
  };
}
export function validate(v: Response, q: Request, id: Identity, build: string, size: number) {
  ensure(
    v.language === 'kotlin' &&
      v.version === '1.0.0' &&
      v.edition === '1.9.0' &&
      v.operation === q.operation &&
      v.buildId === build &&
      same(v.identity, id),
  );
  ensure(
    Object.keys(v).length === 13 &&
      ['completed', 'error', 'limited'].includes(v.status) &&
      ['mapped', 'code-only', 'invalid', 'unsupported'].includes(v.analysis.status),
  );
  const bytes = encoder.encode(q.source);
  function range(r: Range) {
    const ok = (i: number) =>
      Number.isInteger(i) &&
      i >= 0 &&
      i <= bytes.length &&
      (bytes[i] & 192) !== 128 &&
      !(bytes[i] === 10 && bytes[i - 1] === 13);
    ensure(ok(r.start) && ok(r.end) && r.end >= r.start);
  }
  const nodes = v.nodeMap.length;
  v.nodeMap.forEach((n, i) => {
    range(n.byteRange);
    ensure(
      n.id === i + 1 && (!n.parentId ? n.kind === 'fun' : n.parentId > n.id && n.parentId <= nodes),
    );
  });
  function checkDiag(d: Diagnostic | null, status: string) {
    ensure((status === 'completed') === (d === null));
    if (d) {
      range(d.byteRange);
      ensure(
        d.reason &&
          d.nextInput &&
          d.code.startsWith('E_') &&
          (d.nodeId === null || v.nodeMap[d.nodeId - 1]),
      );
    }
  }
  checkDiag(v.diagnostic, v.status);
  const u = v.usage;
  ensure(
    u.requestBytes === wire(q).length &&
      u.resultBytes === size &&
      size <= 16777216 &&
      u.traceBytes <= 8388608 &&
      u.steps <= 20000 &&
      u.output <= 16384 &&
      u.objects <= 4096 &&
      u.peak <= 1048576 &&
      u.fuel <= 1000000,
  );
  if (q.operation === 'analyze' || ['invalid', 'unsupported'].includes(v.analysis.status)) {
    ensure(!v.replay && !v.judgement && !u.steps && !u.traceBytes);
    return;
  }
  let input = q.operation === 'execute' ? q.input : '';
  let selected: Row | undefined;
  if (q.operation === 'judge') {
    const j = v.judgement;
    const bank = cases[q.profile as keyof typeof cases];
    ensure(
      j &&
        j.profile === q.profile &&
        j.reviewCase === q.reviewCase &&
        j.cases.length > 0 &&
        j.cases.length <= bank.length,
    );

    selected = j.cases[q.reviewCase];
    input = bank[q.reviewCase].input;
    ensure(
      same(j.unrun, [...bank.keys()].slice(j.cases.length)) &&
        (j.cases.length === bank.length || v.status === 'limited'),
    );
    for (const [ix, row] of j.cases.entries()) {
      const test = bank[ix];
      checkDiag(row.diagnostic, row.status);
      ensure(
        row.index === ix &&
          row.usage.output === encoder.encode(row.stdout).length &&
          row.events.every((x) => events.has(x)) &&
          same(row.events, [...new Set(row.events)].sort()),
      );
      ensure(
        row.passed ===
          (row.status === 'completed' &&
            test.stdout === row.stdout &&
            test.consumedBytes === row.inputCursor &&
            test.events.every((e) => row.events.includes(e))),
      );
    }
    for (const key of ['steps', 'output', 'objects'] as const)
      ensure(u[key] === j.cases.reduce((sum, r) => sum + r.usage[key], 0));
    ensure(j.cases.reduce((s, row) => s + row.usage.traceBytes, 0) <= 8388608);
    ensure(
      v.status ===
        (j.cases.some((row) => row.status === 'limited')
          ? 'limited'
          : j.cases.some((row) => row.status === 'error')
            ? 'error'
            : 'completed'),
    );
    ensure(
      j.passed === (j.cases.length === bank.length && j.cases.every((row) => row.passed)) &&
        j.passed === (j.passed && v.status === 'completed'),
    );
    if (!selected) {
      ensure(v.status === 'limited' && !v.replay);
      return;
    }
  } else ensure(!v.judgement);
  const r = v.replay;
  ensure(
    r &&
      r.steps.length === (selected?.usage.steps ?? u.steps) &&
      r.terminal.status === (selected?.status ?? v.status) &&
      same(r.terminal.diagnostic, selected ? selected.diagnostic : v.diagnostic),
  );
  ensure(
    encoder.encode(JSON.stringify(r)).length === u.traceBytes &&
      (!selected || selected.usage.traceBytes === u.traceBytes),
  );
  const state = verifyReplay(r, nodes, encoder.encode(input).length);
  if (selected)
    ensure(
      same(selected.events, [...new Set(r.steps.map((s) => s.event))].sort()) &&
        selected.stdout === state.stdout &&
        selected.inputCursor === state.inputCursor,
    );
  else ensure(encoder.encode(String(state.stdout)).length === u.output);
}
export function decode(buf: ArrayBuffer, q: Request, id: Identity, build: string) {
  try {
    const result: Response = JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(buf));
    validate(result, q, id, build, buf.byteLength);
    return result;
  } catch {
    throw Error('E_PROTOCOL_INVALID');
  }
}
