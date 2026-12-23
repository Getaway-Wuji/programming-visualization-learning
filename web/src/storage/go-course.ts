import { supportsCourse } from './course-versions';
import { assertActiveCourseMeta } from './active-course-meta';
import { courseTransaction, type CourseState, type CourseRecipe } from './c6-course';
import { GO_DB_VERSION, GO_STORES } from './go-meta';
import { isGoDocument, isGoLesson, isGoProgress, goExercise } from '../go-course/records';
import { assertPublicRef, isSafeUint, isUtcTime, isUuid, validationInternals } from './validation';
import type { PublicRef } from './model';
import { StorageError } from './errors';

export type Assistance = 'independent' | 'hint' | 'solution';
export interface GoDraftInput {
  source: string;
  input: string;
  note: string;
  sourceRevision: string;
  entry: 'main' | null;
  assistance: Assistance;
  sync: 'code' | 'blocks';
}
export interface GoDraft extends GoDraftInput {
  draftVersion: '1.0.0';
  generation: string;
  documentId: string;
  revision: number;
  updatedAt: string;
}
export type GoFailureReason = 'wrong-output' | 'goal-unmet' | 'program-error';
export interface GoAttempt {
  eventId: string;
  at: string;
  status: 'passed' | 'failed';
  caseCount: number;
  assistance: Assistance;
  failedCaseKey: string | null;
  category: 'wrong-answer' | 'teaching-goal-unmet' | 'program-error' | null;
  reason: GoFailureReason | null;
}
interface ActivityBase {
  activityVersion: '1.0.0';
  generation: string;
  subjectRef: PublicRef;
  revision: number;
}
export type GoCourseActivity = ActivityBase &
  (
    | { kind: 'lesson'; lastReadAt: string; readAt: string; completedAt: string }
    | { kind: 'exercise'; latestAttempt: GoAttempt; firstPass: GoAttempt | null }
  );
export type GoCourseState = CourseState<GoCourseActivity, GoDraft>;
export type GoCourseRows = GoCourseState['rows'];
export type GoCourseRecipe = CourseRecipe<GoCourseActivity, GoDraft>;
export type PrepareGoCourse = (state: GoCourseState) => GoCourseRecipe;
const { row } = validationInternals;
const requireRule: typeof validationInternals.requireRule = validationInternals.requireRule;
export const goAttemptCategory = (reason: GoFailureReason) =>
  reason === 'goal-unmet'
    ? 'teaching-goal-unmet'
    : reason === 'program-error'
      ? 'program-error'
      : 'wrong-answer';

const fields = ['source', 'input', 'sourceRevision', 'entry', 'sync', 'note', 'assistance'];
const validText = (v: unknown, max: number) =>
  typeof v === 'string' && !/[\uD800-\uDFFF]/u.test(v) && new TextEncoder().encode(v).length <= max;
function validHelp(v: unknown) {
  return v === 'independent' || v === 'hint' || v === 'solution';
}
export function assertGoDraftInput(v: unknown): asserts v is GoDraftInput {
  const a = row(v, fields);
  requireRule(
    validText(a.source, 32768) &&
      validText(a.input, 256) &&
      validText(a.note, 8192) &&
      isUuid(a.sourceRevision) &&
      validHelp(a.assistance) &&
      (a.entry === null || a.entry === 'main') &&
      (a.sync === 'code' || (a.sync === 'blocks' && a.entry !== null)),
  );
}
export function draftInput({
  source,
  input,
  sourceRevision,
  entry,
  sync,
  note,
  assistance,
}: GoDraftInput) {
  return { source, input, sourceRevision, entry, sync, note, assistance };
}
export function assertGoCourseState({ snapshot, rows }: GoCourseState) {
  assertActiveCourseMeta(snapshot.meta);
  requireRule(snapshot.meta.dbVersion >= GO_DB_VERSION);
  requireRule(rows.activities.length <= 134 && rows.drafts.length <= 64);
  const revisions = (v: { generation: string; revision: number }) =>
    v.generation === snapshot.meta.generation &&
    isSafeUint(v.revision) &&
    v.revision > 0 &&
    v.revision <= snapshot.meta.revision;
  let bytes = 0;
  const documents = new Set<string>();
  for (const d of rows.drafts) {
    row(d, ['draftVersion', 'generation', 'documentId', 'revision', 'updatedAt', ...fields]);
    requireRule(
      d.draftVersion === '1.0.0' &&
        revisions(d) &&
        isGoDocument(d.documentId) &&
        isUtcTime(d.updatedAt) &&
        !documents.has(d.documentId),
    );
    documents.add(d.documentId);
    assertGoDraftInput(draftInput(d));
    bytes += new TextEncoder().encode(JSON.stringify(d)).length;
  }
  if (bytes > 2097152) throw new StorageError('S_QUOTA');
  const progress = snapshot.progress.filter(isGoProgress);
  const byId = new Map(rows.activities.map((r) => [r.subjectRef?.id, r]));
  requireRule(byId.size === rows.activities.length);
  for (const p of progress) requireRule(byId.has(p.subjectRef.id));
  for (const a of rows.activities) {
    requireRule(a.kind === 'lesson' || a.kind === 'exercise');
    row(a, [
      'activityVersion',
      'generation',
      'subjectRef',
      'revision',
      'kind',
      ...(a.kind === 'lesson'
        ? ['lastReadAt', 'readAt', 'completedAt']
        : ['latestAttempt', 'firstPass']),
    ]);
    assertPublicRef(a.subjectRef);
    requireRule(a.activityVersion === '1.0.0' && revisions(a) && a.subjectRef.version === '1.0.0');
    const facts = progress.filter((p) => p.subjectRef.id === a.subjectRef.id);
    if (a.kind === 'lesson') {
      requireRule(
        isGoLesson(a.subjectRef.id) &&
          isUtcTime(a.readAt) &&
          isUtcTime(a.lastReadAt) &&
          facts.some((p) => p.eventType === 'lesson.completed' && p.lastAt === a.lastReadAt) &&
          isUtcTime(a.completedAt) &&
          facts.some((p) => p.eventType === 'lesson.study-confirmed' && p.firstAt === a.readAt) &&
          facts.some((p) => p.eventType === 'lesson.completed' && p.firstAt === a.completedAt),
      );
      continue;
    }
    const exercise = goExercise(a.subjectRef.id);
    requireRule(exercise);
    requireRule(Boolean(a.firstPass) === facts.some((p) => p.eventType === 'exercise.passed'));
    if (a.firstPass)
      requireRule(
        a.firstPass.status === 'passed' &&
          facts.some((p) => p.eventType === 'exercise.passed' && p.firstAt === a.firstPass!.at) &&
          a.latestAttempt.at >= a.firstPass.at,
      );
    for (const attempt of [a.latestAttempt, ...(a.firstPass ? [a.firstPass] : [])]) {
      row(attempt, [
        'eventId',
        'at',
        'status',
        'caseCount',
        'assistance',
        'failedCaseKey',
        'category',
        'reason',
      ]);
      requireRule(
        isUuid(attempt.eventId) &&
          isUtcTime(attempt.at) &&
          validHelp(attempt.assistance) &&
          attempt.caseCount === exercise.groups,
      );
      requireRule(
        attempt.status === 'passed'
          ? attempt.reason === null && attempt.category === null && attempt.failedCaseKey === null
          : attempt.status === 'failed' &&
              ['wrong-output', 'goal-unmet', 'program-error'].includes(attempt.reason ?? '') &&
              attempt.category === goAttemptCategory(attempt.reason!) &&
              Array.from({ length: exercise.groups }, (_, i) => 'case-' + (i + 1)).includes(
                attempt.failedCaseKey ?? '',
              ),
      );
      requireRule(
        snapshot.receipts.some(
          (r) =>
            isGoProgress(r) &&
            r.eventId === attempt.eventId &&
            r.subjectRef.id === a.subjectRef.id &&
            r.occurredAt === attempt.at &&
            (attempt.status === 'passed'
              ? r.eventType === 'exercise.passed'
              : r.eventType === 'exercise.attempt-evaluated' &&
                r.resultCategory === attempt.category &&
                r.failedCaseKey === attempt.failedCaseKey),
        ),
      );
    }
  }
}
export function goCourseTransaction(
  db: IDBDatabase,
  factory: IDBFactory,
  options?: { generation?: string; revision?: number; prepare?: PrepareGoCourse },
) {
  if (!supportsCourse(db.version, GO_DB_VERSION)) throw new StorageError('S_CONTENT_INCOMPATIBLE');
  return courseTransaction(db, factory, GO_STORES, assertGoCourseState, options);
}
