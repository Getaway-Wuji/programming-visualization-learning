import { contribution } from './basics/contribution';
import { acceptedC6Proof, acceptedC6Request } from '../engine/c6-client';
import { engineBuild } from '../generated/c6-teaching/engine-build';
import { methodEvidence } from './basics/method';
import { comparable } from './projects/independent';
import type { Attempt } from './conditions/execution';
import type { EvidenceEvent, ResultFact } from './evidence';

export function answerShape(source: string) {
  const names = new Map<string, number>();
  return JSON.stringify(
    (JSON.parse(comparable(source)) as string[]).map((t) => {
      if (
        !/^[a-zA-Z_]\w*$/.test(t) ||
        /^(?:if|else|for|while|return|int|void|include|stdio|h|main|printf|scanf|break|continue|do|char|float|double|const|unsigned)$/.test(
          t,
        )
      )
        return t;
      if (!names.has(t)) names.set(t, names.size);
      return names.get(t);
    }),
  );
}
async function digest(data: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}
function observed(a: Attempt, source: string) {
  const [, , unit, stage] = a.documentId.split('.');

  const kind =
    unit === 'C06'
      ? 'for'
      : unit === 'C07'
        ? 'while'
        : unit === 'C05'
          ? 'if'
          : unit === 'C08' && stage === '5'
            ? 'array'
            : null;
  if (kind) {
    const checks = a.checks.map((c) => contribution(c.packet, source, kind));
    if (checks.some((c) => !c || !c.bound) || !checks.some((c) => c?.used)) return false;
    if (kind === 'for' || kind === 'while') {
      if (new Set(checks.map((c) => c?.site)).size !== 1) return false;
      if (
        a.checks.some(({ expected }, i) => Number(expected?.split(' ')[0]) > 0 && !checks[i]?.used)
      )
        return false;
    }
  }
  return a.checks.every(({ packet, input }) => {
    const steps = packet.trace?.steps ?? [];
    const reads = steps.filter((s) => s.kind === 'input.read').length;
    if (input && reads !== input.trim().split(/\s+/).length) return false;
    if (unit === 'C01' && stage === 'change')
      return steps.filter((s) => s.changes.some((c) => c.op === 'output' && c.append)).length === 2;
    if (unit === 'C02') return methodEvidence(packet, source, unit, stage === 'stock');
    if (unit === 'C09' || unit === 'C10')
      return stage === '5' && methodEvidence(packet, source, unit);
    return true;
  });
}

export async function activityProof(
  a: Attempt,
  source: string,
  revision: string,
  start: string,
  reference: string | undefined,
  restored: boolean,
  help: number,
  reason?: [string, string],
): Promise<EvidenceEvent> {
  if (!a.checks.length || !['failed', 'passed'].includes(a.verdict))
    throw Error('missing submission');
  for (const c of a.checks) {
    const proof = acceptedC6Proof(c.packet);
    if (
      !proof ||
      proof.engineBuildSha256 !== engineBuild.wasmSha256 ||
      proof.requestSha256 !== c.requestHash ||
      proof.resultSha256 !== c.resultHash ||
      acceptedC6Request(c.packet)?.source !== source ||
      c.packet.identity.sourceRevision !== revision
    )
      throw Error('stale proof');
  }
  const task = a.documentId,
    shape = answerShape(source);
  let outcome: ResultFact['outcome'] = 'failed';
  if (a.verdict === 'passed') {
    if (reason)
      outcome =
        reason[0] !== a.checks[0].actual.trim()
          ? 'retry'
          : reason[1] === 'copy'
            ? 'reason'
            : 'prediction';
    else if (start || task.includes('.repeat.')) outcome = 'guided';
    else if (!observed(a, source)) outcome = 'output';
    else if (restored) outcome = 'restored';
    else if (reference && shape === answerShape(reference)) outcome = 'repeat';
    else outcome = 'blank';
  }
  return {
    task,
    help,
    fact: {
      id: a.id,
      revision,
      source: a.checks[0].packet.identity.sourceSha256,
      shape: await digest(shape),
      engine: engineBuild.wasmSha256,
      groups: a.checks.length,
      digest: await digest(JSON.stringify(a.checks.map((c) => [c.requestHash, c.resultHash]))),
      outcome,
    },
  };
}
