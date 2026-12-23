import { studioStep, type Experiment } from '../short-course/catalog';
import type { RustResponse } from '../engine/rust2018-protocol';
import { applyRustLearningEvent } from './domain';
import {
  rustExercise,
  rustPackageRef,
  isRustDocument,
  isRustLesson,
} from '../rust2018-course/identities';
import type { LearningReceiptSummary } from './types';
import type { SaveResult, StorageClient, StorageMutation } from '../storage/client';
import type { StorageSnapshot } from '../storage/model';
import type { JavaAttempt, JavaCourseActivity, PrepareJavaCourse } from '../storage/java-course';
import { StorageError } from '../storage/errors';
import { localDateAt } from '../storage/validation';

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

export class RustLearningSession {
  private occurrences = new WeakMap<
    RustResponse,
    { at: string; generation: string; epoch: number }
  >();
  constructor(private readonly hooks: SessionHooks) {}

  private readCourse(storage: StorageClient) {
    return storage.readRustCourse();
  }

  private commitCourse(
    storage: StorageClient,
    generation: string,
    revision: number,
    prepare: PrepareJavaCourse,
  ) {
    return storage.commitRustCourse(generation, revision, prepare);
  }

  private meta(epoch: number, generation?: string) {
    const state = this.hooks.current();
    if (state.epoch !== epoch || (generation && generation !== state.snapshot?.meta.generation))
      throw new StorageError('S_GENERATION_STALE');
    if (!state.writable || !state.snapshot || state.snapshot.meta.dbVersion < 14)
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

  recordLesson(id: string, epoch: number, at = this.hooks.clock()) {
    if (!isRustLesson(id)) return Promise.reject(new StorageError('S_CONTENT_INCOMPATIBLE'));
    return this.record(id, epoch, at, null);
  }

  async recordJudge(id: string, response: RustResponse, epoch: number, revision: string) {
    if (!rustExercise(id)) throw new StorageError('S_CONTENT_INCOMPATIBLE');
    const { generation } = this.meta(epoch);
    const { currentRustExecution } = await import('../engine/rust2018-client');
    const guard = () => {
      this.meta(epoch, generation);
      const proof = currentRustExecution(response);
      if (
        proof?.request.operation !== 'judge' ||
        proof.request.profile !== id ||
        proof.request.sourceRevision !== revision
      )
        throw new StorageError('S_CONTENT_INCOMPATIBLE');
    };
    guard();
    const result = response.judgement;
    if (
      !result ||
      response.status === 'limited' ||
      result.cases.length !== 4 ||
      result.cases.some((group) => group.status === 'limited')
    )
      return null;
    const first = result.cases.find((group) => !group.passed);
    if (result.passed !== !first) throw new StorageError('S_CONTENT_INCOMPATIBLE');
    const occurrence = this.occurrences.get(response) ?? {
      at: this.hooks.clock(),
      generation,
      epoch,
    };
    if (occurrence.generation !== generation || occurrence.epoch !== epoch)
      throw new StorageError('S_GENERATION_STALE');
    this.occurrences.set(response, occurrence);
    const attempt: JavaAttempt = {
      eventId: response.identity.runId,
      at: occurrence.at,
      status: first ? 'failed' : 'passed',
      caseCount: 4,
      failedCaseKey: first ? `case-${first.index + 1}` : null,
      category: first ? (first.status === 'completed' ? 'wrong-answer' : 'program-error') : null,
    };
    return this.record(id, epoch, occurrence.at, attempt, guard);
  }

  private async record(
    id: string,
    epoch: number,
    at: string,
    attempt: JavaAttempt | null,
    guard = () => {},
  ) {
    const { generation } = this.meta(epoch);
    if (this.hooks.current().rollback) throw new StorageError('S_DATE_INVALID');
    const eventId = attempt?.eventId ?? crypto.randomUUID();
    return this.hooks.run(async () => {
      this.meta(epoch, generation);
      guard();
      await this.hooks.openDay(generation, at);
      const storage = this.hooks.storage();
      const current = await this.readCourse(storage);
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
            packageRef: rustPackageRef,
            subjectRef: { id, version: '1.0.0' },
            learningRevision: 1,
          };
          const operations = this.hooks.rewards(
            applyRustLearningEvent(snapshot, {
              generation,
              receipt,
            }),
          );
          const base = {
            activityVersion: '2.2.0' as const,
            generation,
            subjectRef: receipt.subjectRef,
            revision: snapshot.meta.revision + 1,
          };
          const previous = rows.activities.find((row) => row.subjectRef.id === id);
          const firstAt = (eventType: 'lesson.study-confirmed' | 'lesson.completed') =>
            operations.find((op) => op.store === 'progress' && op.value.eventType === eventType)
              ?.value;
          let activity: JavaCourseActivity;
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
    source: string,
    expectedDraft: number | null,
    epoch: number,
    experiment?: Experiment,
  ) {
    if (experiment ? !studioStep('rust', id) : !isRustDocument(id))
      throw new StorageError('S_CONTENT_INCOMPATIBLE');
    const { generation } = this.meta(epoch);
    return this.hooks.run(async () => {
      const storage = this.hooks.storage();
      const { snapshot } = await this.readCourse(storage);
      const saved = await this.commitCourse(
        storage,
        generation,
        snapshot.meta.revision,
        (state) => {
          this.meta(epoch, generation);
          const prior = state.rows.drafts.find((row) => row.documentId === id);
          if ((prior?.revision ?? null) !== expectedDraft)
            throw new StorageError('S_REVISION_CONFLICT');
          if ((prior?.experiment?.help ?? 0) > (experiment?.help ?? 0))
            throw new StorageError('S_REVISION_CONFLICT');
          if (!experiment && prior?.source === source) return { operations: [] };
          return {
            operations: [],
            draft: {
              draftVersion: '2.2.0',
              generation,
              documentId: id,
              ...(experiment ? { experiment } : {}),
              source,
              revision: state.snapshot.meta.revision + 1,
              updatedAt: this.hooks.clock(),
            },
          };
        },
      );
      await this.hooks.saved(saved, generation, epoch);
      const current = await this.read(epoch);
      const savedDraft = current.drafts.find((row) => row.documentId === id);
      if (
        savedDraft?.source !== source ||
        JSON.stringify(savedDraft.experiment) !== JSON.stringify(experiment)
      )
        throw new StorageError('S_REVISION_CONFLICT');
      return savedDraft;
    });
  }
}
