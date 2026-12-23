import { isUtcTime, isUuid, validationInternals } from '../../storage/validation';
import { StorageError } from '../../storage/errors';
export interface Report {
  hints?: number;
  comparison?: { revision: string; change: 'same' | 'different' } | null;
  at: string;
  engine: string;
  sourceHash: string;
  outcome: 'passed' | 'failed' | 'unverified';
  groups: { input: string; reads: number; request: string; result: string }[];
}
export interface Notes {
  inheritedHints?: number | 'unknown';
  title: string;
  hints: number;
  starter: boolean;
  origin: string | null;
  report: Report | null;
}
export interface Version extends Notes {
  source: string;
  input: string;
  sourceRevision: string;
  at: string;
}
export interface Archive extends Notes {
  history: Version[];
}
export const stageKey = (id: string) => 'c6.project.v1.' + id;
export const maxVersions = 12;
// Early 2.1.0 archives predate both assistance fields. Validate the pair together.
function noteKeys(value: unknown) {
  const extended = !!value && typeof value === 'object' && Object.hasOwn(value, 'inheritedHints');
  return [...(extended ? ['inheritedHints'] : []), 'title', 'hints', 'starter', 'origin', 'report'];
}
const { row } = validationInternals;
function valid(ok: unknown): asserts ok {
  if (!ok) throw new StorageError('S_RECORD_INVALID');
}
function list(items: unknown, limit: number): asserts items is unknown[] {
  valid(
    Array.isArray(items) &&
      items.length <= limit &&
      Reflect.ownKeys(items).length === items.length + 1,
  );
  for (let i = 0; i < items.length; i++)
    valid(
      Object.getOwnPropertyDescriptor(items, i)?.enumerable &&
        Object.hasOwn(Object.getOwnPropertyDescriptor(items, i)!, 'value'),
    );
}
const hash = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
function notes(r: Record<string, unknown>, key: string) {
  const legacy = !Object.hasOwn(r, 'inheritedHints');
  valid(
    typeof r.title === 'string' &&
      r.title.length <= 48 &&
      typeof r.starter === 'boolean' &&
      (legacy ||
        r.inheritedHints === 'unknown' ||
        [0, 1, 2, 3].includes(r.inheritedHints as number)) &&
      [0, 1, 2, 3].includes(Number.isInteger(r.hints) ? Number(r.hints) : -1),
  );
  valid(
    r.origin === null ||
      (typeof r.origin === 'string' &&
        (r.origin.slice(0, 5) === key.slice(-5) ||
          r.origin.slice(0, 5) === key.slice(-5, -1) + (Number(key.at(-1)) - 1)) &&
        r.origin[5] === ':' &&
        Number(r.origin[4]) >= 1 &&
        isUuid(r.origin.slice(6))),
  );
  if (r.report === null) return;
  const compare = key.endsWith('P02.2') || key.endsWith('P03.2');
  const p = row(r.report, [
    ...(compare ? ['comparison'] : []),
    ...(legacy ? [] : ['hints']),
    'at',
    'engine',
    'sourceHash',
    'outcome',
    'groups',
  ]);
  valid(
    isUtcTime(p.at) &&
      (legacy || [0, 1, 2, 3].includes(p.hints as number)) &&
      hash(p.engine) &&
      hash(p.sourceHash) &&
      (p.outcome === 'passed' || p.outcome === 'failed' || p.outcome === 'unverified'),
  );
  if (compare && p.comparison !== null) {
    const c = row(p.comparison, ['revision', 'change']);
    valid(isUuid(c.revision) && (c.change === 'same' || c.change === 'different'));
  }
  list(p.groups, 12);
  valid(p.groups.length > 0);
  for (const item of p.groups) {
    const g = row(item, ['input', 'reads', 'request', 'result']);
    valid(
      typeof g.input === 'string' &&
        g.input.length <= 256 &&
        Number.isSafeInteger(g.reads) &&
        Number(g.reads) >= 0 &&
        hash(g.request) &&
        hash(g.result),
    );
  }
}
// Additional metadata lives in the same revision-checked draft transaction.
// Even a valid imported report is history only. Never grant a course result.
export function assertArchive(key: string, value: unknown) {
  valid(/^c6\.project\.v1\.(?:P01\.[1-7]|P0[23]\.[12])$/.test(key));
  const a = row(value, [...noteKeys(value), 'history']);
  notes(a, key);
  list(a.history, maxVersions);
  for (const v of a.history) {
    const r = row(v, [...noteKeys(v), 'source', 'input', 'sourceRevision', 'at']);
    notes(r, key);
    valid(
      isUtcTime(r.at) &&
        isUuid(r.sourceRevision) &&
        typeof r.source === 'string' &&
        new TextEncoder().encode(r.source).length <= 32768 &&
        typeof r.input === 'string' &&
        r.input.length <= 256,
    );
  }
  valid(new TextEncoder().encode(JSON.stringify(value)).length <= 262144);
}
