import { StorageError } from '../storage/errors';
import { isUtcTime, isUuid, validationInternals } from '../storage/validation';
import type { C6CourseDraft } from './model';

// A bounded, versioned companion to C drafts. No raw code, input or trace.
export const recordKey = 'c6.evidence.v1';
export interface ResultFact {
  id: string;
  revision: string;
  source: string;
  shape: string;
  engine: string;
  digest: string;
  groups: number;
  at: string;
  day: string;
  generation: string;
  outcome:
    | 'failed'
    | 'output'
    | 'guided'
    | 'blank'
    | 'restored'
    | 'repeat'
    | 'prediction'
    | 'reason'
    | 'retry'
    | 'skipped';
  help: number;
}
export interface TopicRecord {
  task: string;
  help: number;
  helpAt: string | null;
  latest: ResultFact | null;
  first: ResultFact | null;
}
export type EvidenceEvent = {
  task: string;
  help: number;
  fact?: Omit<ResultFact, 'at' | 'day' | 'generation' | 'help'>;
};
export function evidenceOf(drafts?: readonly C6CourseDraft[]) {
  return drafts?.find((d) => d.documentId === recordKey)?.evidence ?? [];
}
const known =
  /^c\.hands-on\.(?:C05\.(?:gap|age|cash|loan|bus)|C02\.(?:[2-5]|repeat|stock|change|why)|C(?:01|0[346789]|10)\.(?:[2-5]|change))\.v1$/;
export const tracked = (key: string) => known.test(key);
export function family(task: string) {
  return task.replace('.C02.repeat.', '.C02.5.').replace('.C02.change.', '.C02.stock.');
}
export function assistance(rows: TopicRecord[], task: string) {
  return Math.max(0, ...rows.filter((row) => family(row.task) === family(task)).map((r) => r.help));
}
export const variant = (task: string) =>
  /\.(?:stock|loan|bus|change)\.v1$/.test(task) && !task.includes('C02.change');
export function mergeEvidence(
  drafts: C6CourseDraft[],
  event: EvidenceEvent,
  at: string,
  day: string,
  generation: string,
) {
  const { task, fact } = event;
  const rows = evidenceOf(drafts);
  const old = rows.find((r) => r.task === task);
  const help = Math.max(event.help, old?.help ?? 0);
  const used = Math.max(help, assistance(rows, task));
  let latest = old?.latest ?? null;
  let first = old?.first ?? null;
  if (fact && fact.id !== latest?.id) {
    let outcome = fact.outcome;
    if (used && ['repeat', 'restored', 'skipped'].includes(outcome)) outcome = 'guided';
    if (outcome === 'blank') {
      if (used) outcome = 'guided';
      else if (drafts.some((d) => family(d.documentId) === family(task))) outcome = 'restored';
      else if (
        first ||
        rows.some((r) =>
          [r.first, r.latest].some((s) => s?.shape === fact.shape && s.outcome !== 'failed'),
        )
      )
        outcome = 'repeat';
    }
    latest = { ...fact, outcome, help: used, at, day, generation };
    if (!first && (outcome === 'blank' || outcome === 'reason')) first = latest;
  }
  return [
    ...rows.filter((r) => r.task !== task),
    { task, help, helpAt: help > (old?.help ?? 0) ? at : (old?.helpAt ?? null), latest, first },
  ];
}
function requireValid(v: unknown): asserts v {
  if (!v) throw new StorageError('S_RECORD_INVALID');
}
const level = (v: unknown) => Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 4;
const hash = (v: unknown) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
const { row } = validationInternals;
export function validateEvidence(items: unknown) {
  requireValid(
    Array.isArray(items) &&
      items.length > 0 &&
      items.length <= 64 &&
      Reflect.ownKeys(items).length === items.length + 1,
  );
  const ids = new Set();
  for (let i = 0; i < items.length; i++) {
    const entry = Object.getOwnPropertyDescriptor(items, i);
    requireValid(entry?.enumerable && 'value' in entry);
    const r = row(entry.value, ['task', 'help', 'helpAt', 'latest', 'first']);
    requireValid(
      typeof r.task === 'string' &&
        tracked(r.task) &&
        !ids.has(r.task) &&
        level(r.help) &&
        (r.help ? isUtcTime(r.helpAt) : r.helpAt === null) &&
        (r.help || r.latest),
    );
    ids.add(r.task);
    for (const key of ['latest', 'first']) {
      if (r[key] === null) continue;
      const f = row(r[key], [
        'id',
        'revision',
        'source',
        'shape',
        'engine',
        'digest',
        'groups',
        'at',
        'day',
        'generation',
        'outcome',
        'help',
      ]);
      requireValid(
        isUuid(f.id) &&
          isUuid(f.revision) &&
          isUuid(f.generation) &&
          isUtcTime(f.at) &&
          typeof f.day === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(f.day) &&
          [f.source, f.shape, f.engine, f.digest].every(hash) &&
          Number.isInteger(f.groups) &&
          Number(f.groups) > 0 &&
          Number(f.groups) <= 32 &&
          level(f.help),
      );
      requireValid(
        typeof f.outcome === 'string' &&
          [
            'failed',
            'output',
            'guided',
            'blank',
            'restored',
            'repeat',
            'prediction',
            'reason',
            'retry',
            'skipped',
          ].includes(f.outcome),
      );
      if (key === 'first') requireValid(f.outcome === 'blank' || f.outcome === 'reason');
      if (f.outcome === 'blank')
        requireValid(
          f.help === 0 &&
            /\.(5|cash|stock|change|bus|loan)\.v1$/.test(r.task) &&
            !r.task.includes('C02.change'),
        );
      if (['prediction', 'reason', 'retry'].includes(f.outcome))
        requireValid(r.task.endsWith('.why.v1'));
    }
  }
}
