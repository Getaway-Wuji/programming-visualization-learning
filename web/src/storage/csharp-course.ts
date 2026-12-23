import { supportsCourse } from './course-versions';
import { assertActiveCourseMeta } from './active-course-meta';
import { courseTransaction, type CourseState, type CourseRecipe } from './c6-course';
import { CSHARP_DB_VERSION, CSHARP_STORES } from './csharp-meta';
import {
  isCsharpDocument,
  isCsharpLesson,
  isCsharpProgress,
  csharpExercise,
} from '../csharp-course/records';
import { assertPublicRef, isSafeUint, isUtcTime, isUuid, validationInternals } from './validation';
import type { PublicRef } from './model';
import { StorageError } from './errors';

export type Assistance = 'independent' | 'hint' | 'solution';
export interface CsharpDraftInput {
  source: string;
  input: string;
  note: string;
  sourceRevision: string;
  entry: 'top' | 'Main' | null;
  assistance: Assistance;
  sync: 'code' | 'blocks';
}
export interface CsharpDraft extends CsharpDraftInput {
  draftVersion: '1.0.0';
  generation: string;
  documentId: string;
  revision: number;
  updatedAt: string;
}
export type CsharpFailureReason = 'wrong-output' | 'goal-unmet' | 'program-error';
export interface CsharpAttempt {
  eventId: string;
  at: string;
  status: 'passed' | 'failed';
  caseCount: number;
  assistance: Assistance;
  failedCaseKey: string | null;
  category: 'wrong-answer' | 'teaching-goal-unmet' | 'program-error' | null;
  reason: CsharpFailureReason | null;
}
interface ActivityBase {
  activityVersion: '1.0.0';
  generation: string;
  subjectRef: PublicRef;
  revision: number;
}
export type CsharpCourseActivity = ActivityBase &
  (
    | { kind: 'lesson'; lastReadAt: string; readAt: string; completedAt: string }
    | { kind: 'exercise'; latestAttempt: CsharpAttempt; firstPass: CsharpAttempt | null }
  );
export type CsharpCourseState = CourseState<CsharpCourseActivity, CsharpDraft>;
export type CsharpCourseRows = CsharpCourseState['rows'];
export type CsharpCourseRecipe = CourseRecipe<CsharpCourseActivity, CsharpDraft>;
export type PrepareCsharpCourse = (state: CsharpCourseState) => CsharpCourseRecipe;
const { row } = validationInternals;
const requireRule: typeof validationInternals.requireRule = validationInternals.requireRule;
export const csharpAttemptCategory = (reason: CsharpFailureReason) =>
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
export function assertCsharpDraftInput(v: unknown): asserts v is CsharpDraftInput {
  const a = row(v, fields);
  requireRule(
    validText(a.source, 32768) &&
      validText(a.input, 256) &&
      validText(a.note, 8192) &&
      isUuid(a.sourceRevision) &&
      validHelp(a.assistance) &&
      (a.entry === null || a.entry === 'top' || a.entry === 'Main') &&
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
}: CsharpDraftInput) {
  return { source, input, sourceRevision, entry, sync, note, assistance };
}
export function assertCsharpCourseState({ snapshot, rows }: CsharpCourseState) {
  assertActiveCourseMeta(snapshot.meta);
  requireRule(snapshot.meta.dbVersion >= CSHARP_DB_VERSION);
  requireRule(rows.activities.length <= 191 && rows.drafts.length <= 64);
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
        isCsharpDocument(d.documentId) &&
        isUtcTime(d.updatedAt) &&
        !documents.has(d.documentId),
    );
    documents.add(d.documentId);
    assertCsharpDraftInput(draftInput(d));
    bytes += new TextEncoder().encode(JSON.stringify(d)).length;
  }
  if (bytes > 2097152) throw new StorageError('S_QUOTA');
  const progress = snapshot.progress.filter(isCsharpProgress);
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
        isCsharpLesson(a.subjectRef.id) &&
          isUtcTime(a.readAt) &&
          isUtcTime(a.lastReadAt) &&
          facts.some((p) => p.eventType === 'lesson.completed' && p.lastAt === a.lastReadAt) &&
          isUtcTime(a.completedAt) &&
          facts.some((p) => p.eventType === 'lesson.study-confirmed' && p.firstAt === a.readAt) &&
          facts.some((p) => p.eventType === 'lesson.completed' && p.firstAt === a.completedAt),
      );
      continue;
    }
    const exercise = csharpExercise(a.subjectRef.id);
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
              attempt.category === csharpAttemptCategory(attempt.reason!) &&
              Array.from({ length: exercise.groups }, (_, i) => 'case-' + (i + 1)).includes(
                attempt.failedCaseKey ?? '',
              ),
      );
      requireRule(
        snapshot.receipts.some(
          (r) =>
            isCsharpProgress(r) &&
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
export function csharpCourseTransaction(
  db: IDBDatabase,
  factory: IDBFactory,
  options?: { generation?: string; revision?: number; prepare?: PrepareCsharpCourse },
) {
  if (!supportsCourse(db.version, CSHARP_DB_VERSION))
    throw new StorageError('S_CONTENT_INCOMPATIBLE');
  return courseTransaction(db, factory, CSHARP_STORES, assertCsharpCourseState, options);
}
