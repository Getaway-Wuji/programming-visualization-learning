import type { Progress, Receipt, Ref } from '../storage/model';
import {
  stageDocuments,
  kotlinLessonIds,
  kotlinProfiles,
} from '../generated/learning-navigation/kotlin-ids';

export const kotlinPackageRef = { id: 'content.kotlin.book', version: '1.0.0' } as const;
export const kotlinFreeDocument = 'kotlin.document.free';
const lessons = new Set<string>(kotlinLessonIds);
const runnableLessons = new Set<string>(Object.values(kotlinProfiles).map((p) => p.lesson));
export const kotlinExercises: Readonly<
  Record<
    string,
    { lesson: string; title: string; groups: number; profile: string; review: readonly number[] }
  >
> = kotlinProfiles;
export const kotlinExercise = (id: string) =>
  Object.hasOwn(kotlinExercises, id) ? kotlinExercises[id] : undefined;
export const isKotlinLesson = (id: string) => lessons.has(id);
export const isKotlinDocument = (id: string) =>
  (stageDocuments as readonly string[]).includes(id) ||
  id === kotlinFreeDocument ||
  Boolean(kotlinExercise(id)) ||
  runnableLessons.has(id);
export const isKotlinPackage = (ref: Ref) =>
  ref.id === kotlinPackageRef.id && ref.version === kotlinPackageRef.version;
export const isKotlinSubject = (event: string, id: string) =>
  event.startsWith('lesson.')
    ? isKotlinLesson(id)
    : event.startsWith('exercise.') && Boolean(kotlinExercise(id));
export const isKotlinProgress = (row: Progress | Receipt) =>
  row.subjectRef.version === '1.0.0' &&
  row.learningRevision === 1 &&
  row.packageRef !== null &&
  isKotlinPackage(row.packageRef) &&
  isKotlinSubject(row.eventType, row.subjectRef.id);
