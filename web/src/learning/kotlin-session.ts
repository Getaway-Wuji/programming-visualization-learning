import { stageMatches } from '../kotlin-course/stages';
import { testCases } from '../kotlin-course/cases';
import type { Response as KotlinResult } from '../engine/kotlin-protocol';
import { applyKotlinLearningEvent } from './domain';
import {
  kotlinExercise,
  kotlinPackageRef,
  isKotlinDocument,
  isKotlinLesson,
} from '../kotlin-course/records';
import type { LearningReceiptSummary } from './types';
import type { SaveResult, StorageClient, StorageMutation } from '../storage/client';
import type { StorageSnapshot } from '../storage/model';
import {
  assertKotlinDraftInput,
  kotlinAttemptCategory,
  type KotlinDraftInput,
  type KotlinAttempt,
  type KotlinCourseActivity,
  type PrepareKotlinCourse,
} from '../storage/kotlin-course';
import { StorageError } from '../storage/errors';
import { localDateAt, isSafeUint } from '../storage/validation';
import { draftInput, type Assistance } from '../storage/kotlin-course';

interface SessionHooks {
  current: () => {
    epoch: number;
    snapshot: StorageSnapshot | null;
    writable: boolean;
    rollback: boolean;
  };
  storage: () => StorageClient;
  run: <T>(action: () => Promise<T>) => Promise<T>;
  openDay: (generation: string, at: string) => Promise<void>;
  saved: (result: SaveResult, generation: string, epoch: number) => Promise<SaveResult>;
  rewards: (operations: StorageMutation[]) => StorageMutation[];
  clock: () => string;
}

export class KotlinLearningSession {
  private occurrences = new WeakMap<
    KotlinResult,
    { at: string; generation: string; epoch: number }
  >();
  constructor(private readonly hooks: SessionHooks) {}

  private readCourse(storage: StorageClient) {
    return storage.readKotlinCourse();
  }

  private commitCourse(
    storage: StorageClient,
    generation: string,
    revision: number,
    prepare: PrepareKotlinCourse,
  ) {
    return storage.commitKotlinCourse(generation, revision, prepare);
  }

  private meta(epoch: number, generation?: string) {
    const state = this.hooks.current();
    if (state.epoch !== epoch || (generation && generation !== state.snapshot?.meta.generation))
      throw new StorageError('S_GENERATION_STALE');
    if (!state.writable || !state.snapshot || state.snapshot.meta.dbVersion < 18)
      throw new StorageError('S_STORAGE_UNAVAILABLE');
    return state.snapshot.meta;
  }

  async read(epoch: number) {
    const { generation } = this.meta(epoch);
    const current = await this.readCourse(this.hooks.storage());
    this.meta(epoch, generation);
    if (current.snapshot.meta.generation !== generation)
      throw new StorageError('S_GENERATION_STALE');
    return current.rows;
  }

  async readActivities(epoch: number) {
    return (await this.read(epoch)).activities;
  }
  async readDraft(id: string, epoch: number) {
    if (!isKotlinDocument(id)) throw new StorageError('S_CONTENT_INCOMPATIBLE');
    return (await this.read(epoch)).drafts.find((draft) => draft.documentId === id) ?? null;
  }

  recordLesson(id: string, epoch: number, at = this.hooks.clock()) {
    if (!isKotlinLesson(id)) return Promise.reject(new StorageError('S_CONTENT_INCOMPATIBLE'));
    return this.record(id, epoch, at, null);
  }

  async recordJudge(id: string, response: KotlinResult, epoch: number, assistance: Assistance) {
    const exercise = kotlinExercise(id);
    if (!exercise) throw new StorageError('S_CONTENT_INCOMPATIBLE');
    const { generation } = this.meta(epoch);
    const { currentKotlinExecution } = await import('../engine/kotlin-client');
    const guard = () => {
      this.meta(epoch, generation);
      const proof = currentKotlinExecution(response);
      if (
        !proof ||
        proof.request.operation !== 'judge' ||
        proof.request.profile !== exercise.profile ||
        proof.packageRef !== kotlinPackageRef.id + '@' + kotlinPackageRef.version ||
        (proof.documentId !== id && !stageMatches(proof.documentId, id)) ||
        proof.request.runId !== response.identity.runId ||
        proof.request.sourceRevision !== response.identity.sourceRevision ||
        (response.judgement && response.judgement.profile !== exercise.profile)
      )
        throw new StorageError('S_CONTENT_INCOMPATIBLE');
    };
    guard();
    const result = response.judgement;
    if (!result || response.status === 'limited' || result.unrun.length) return null;
    const cases = result.cases;
    if (
      cases.length !== exercise.groups ||
      cases.some((g, i) => g.index !== i || g.status === 'limited') ||
      result.passed !== cases.every((g) => g.passed)
    )
      throw new StorageError('S_CONTENT_INCOMPATIBLE');
    const first = cases.find((g) => !g.passed);
    const reason = first
      ? first.status === 'error'
        ? 'program-error'
        : first.stdout !== testCases(id)[first.index].stdout
          ? 'wrong-output'
          : first.inputCursor !== testCases(id)[first.index].consumedBytes
            ? 'wrong-input'
            : 'goal-unmet'
      : null;
    const occurrence = this.occurrences.get(response) ?? {
      at: this.hooks.clock(),
      generation,
      epoch,
    };
    if (occurrence.generation !== generation || occurrence.epoch !== epoch)
      throw new StorageError('S_GENERATION_STALE');
    this.occurrences.set(response, occurrence);
    const attempt: KotlinAttempt = {
      eventId: response.identity.runId,
      at: occurrence.at,
      status: first ? 'failed' : 'passed',
      caseCount: exercise.groups,
      assistance,
      failedCaseKey: first ? `case-${first.index + 1}` : null,
      category: reason ? kotlinAttemptCategory(reason) : null,
      reason,
    };
    return this.record(id, epoch, occurrence.at, attempt, guard);
  }

  private async record(
    id: string,
    epoch: number,
    at: string,
    attempt: KotlinAttempt | null,
    guard = () => {},
  ) {
    const { generation } = this.meta(epoch);
    if (this.hooks.current().rollback) throw new StorageError('S_DATE_INVALID');
    const eventId = attempt?.eventId ?? crypto.randomUUID();
    return this.hooks.run(async () => {
      this.meta(epoch, generation);
      guard();
      await this.hooks.openDay(generation, at);
      this.meta(epoch, generation);
      guard();
      const storage = this.hooks.storage();
      const current = await this.readCourse(storage);
      this.meta(epoch, generation);
      guard();
      const saved = await this.commitCourse(
        storage,
        generation,
        current.snapshot.meta.revision,
        ({ snapshot, rows }) => {
          this.meta(epoch, generation);
          guard();
          const localDate = localDateAt(at, snapshot.meta.timeZone);
          const goal = snapshot.goals.find((g) => g.localDate === localDate);
          if (!goal) throw new StorageError('S_DATE_INVALID');
          if (
            !attempt &&
            snapshot.dailyFacts.some(
              (fact) =>
                fact.localDate === localDate &&
                fact.eventType === 'lesson.completed' &&
                fact.subjectRef.id === id,
            )
          )
            return { operations: [] };
          const event = !attempt
            ? ({ eventType: 'lesson.study-confirmed', result: 'confirmed' } as const)
            : attempt.status === 'passed'
              ? ({ eventType: 'exercise.passed', result: 'passed' } as const)
              : ({
                  eventType: 'exercise.attempt-evaluated',
                  result: 'failed',
                  resultCategory: attempt.category!,
                  failedCaseKey: attempt.failedCaseKey,
                } as const);
          const receipt: LearningReceiptSummary = {
            ...event,
            eventId,
            goalVersion: goal.goalVersion,
            occurredAt: at,
            localDate,
            packageRef: kotlinPackageRef,
            subjectRef: { id, version: '1.0.0' },
            learningRevision: 1,
          };
          const operations = this.hooks.rewards(
            applyKotlinLearningEvent(snapshot, {
              generation,
              receipt,
            }),
          );
          const base = {
            activityVersion: '1.0.0' as const,
            generation,
            subjectRef: receipt.subjectRef,
            revision: snapshot.meta.revision + 1,
          };
          const previous = rows.activities.find((row) => row.subjectRef.id === id);
          const firstAt = (eventType: 'lesson.study-confirmed' | 'lesson.completed') =>
            operations.find((op) => op.store === 'progress' && op.value.eventType === eventType)
              ?.value;
          let activity: KotlinCourseActivity;
          if (attempt) {
            const old = previous?.kind === 'exercise' ? previous : null;
            const firstPass =
              attempt.status === 'passed' && (!old?.firstPass || attempt.at < old.firstPass.at)
                ? attempt
                : (old?.firstPass ?? null);
            activity = {
              ...base,
              kind: 'exercise',
              latestAttempt: old && old.latestAttempt.at > attempt.at ? old.latestAttempt : attempt,
              firstPass,
            };
          } else {
            const old = previous?.kind === 'lesson' ? previous : null;
            const recorded = (
              type: 'lesson.study-confirmed' | 'lesson.completed',
              fallback: string,
            ) => {
              const row = firstAt(type);
              return row && 'firstAt' in row ? row.firstAt : fallback;
            };
            activity = {
              ...base,
              kind: 'lesson',
              lastReadAt: old && old.lastReadAt > at ? old.lastReadAt : at,
              readAt: recorded('lesson.study-confirmed', old?.readAt ?? at),
              completedAt: recorded('lesson.completed', old?.completedAt ?? at),
            };
          }
          return { receipt, operations, activities: [activity] };
        },
      );
      return this.hooks.saved(saved, generation, epoch);
    });
  }

  async saveDraft(
    id: string,
    input: KotlinDraftInput,
    expectedDraft: number | null,
    epoch: number,
  ) {
    if (!isKotlinDocument(id)) throw new StorageError('S_CONTENT_INCOMPATIBLE');
    if (expectedDraft !== null && (!isSafeUint(expectedDraft) || expectedDraft === 0))
      throw new StorageError('S_RECORD_INVALID');
    // Capture both inputs synchronously before the queue can yield to another edit.
    assertKotlinDraftInput(input);
    const captured = structuredClone(input);
    const capturedJson = JSON.stringify(draftInput(captured));
    const { generation } = this.meta(epoch);
    return this.hooks.run(async () => {
      this.meta(epoch, generation);
      const storage = this.hooks.storage();
      const { snapshot } = await this.readCourse(storage);
      this.meta(epoch, generation);
      const saved = await this.commitCourse(
        storage,
        generation,
        snapshot.meta.revision,
        (state) => {
          this.meta(epoch, generation);
          const prior = state.rows.drafts.find((row) => row.documentId === id);
          if ((prior?.revision ?? null) !== expectedDraft)
            throw new StorageError('S_REVISION_CONFLICT');
          if (prior && JSON.stringify(draftInput(prior)) === capturedJson)
            return { operations: [] };
          return {
            operations: [],
            draft: {
              draftVersion: '1.0.1',
              language: 'kotlin',
              packageRef: kotlinPackageRef,
              generation,
              documentId: id,
              ...captured,
              revision: state.snapshot.meta.revision + 1,
              updatedAt: this.hooks.clock(),
            },
          };
        },
      );
      await this.hooks.saved(saved, generation, epoch);
      const current = await this.read(epoch);
      const savedDraft = current.drafts.find((row) => row.documentId === id);
      if (!savedDraft || JSON.stringify(draftInput(savedDraft)) !== capturedJson)
        throw new StorageError('S_REVISION_CONFLICT');
      return savedDraft;
    });
  }
}
