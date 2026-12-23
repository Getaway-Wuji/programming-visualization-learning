import type { Progress, Receipt, Ref } from '../storage/model';
import {
  stageDocuments,
  csharpLessonIds,
  csharpProfiles,
} from '../generated/learning-navigation/csharp-ids';

export const csharpPackageRef = { id: 'content.csharp.book', version: '1.0.0' } as const;
export const csharpFreeDocument = 'csharp.document.free';
const lessons = new Set<string>(csharpLessonIds);
const runnableLessons = new Set<string>(Object.values(csharpProfiles).map((p) => p.lesson));
export const csharpExercises: Readonly<
  Record<string, { lesson: string; title: string; groups: number }>
> = csharpProfiles;
export const csharpExercise = (id: string) =>
  Object.hasOwn(csharpExercises, id) ? csharpExercises[id] : undefined;
export const isCsharpLesson = (id: string) => lessons.has(id);
export const isCsharpDocument = (id: string) =>
  (stageDocuments as readonly string[]).includes(id) ||
  id === csharpFreeDocument ||
  Boolean(csharpExercise(id)) ||
  runnableLessons.has(id);
export const isCsharpPackage = (ref: Ref) =>
  ref.id === csharpPackageRef.id && ref.version === csharpPackageRef.version;
export const isCsharpSubject = (event: string, id: string) =>
  event.startsWith('lesson.')
    ? isCsharpLesson(id)
    : event.startsWith('exercise.') && Boolean(csharpExercise(id));
export const isCsharpProgress = (row: Progress | Receipt) =>
  row.subjectRef.version === '1.0.0' &&
  row.learningRevision === 1 &&
  row.packageRef !== null &&
  isCsharpPackage(row.packageRef) &&
  isCsharpSubject(row.eventType, row.subjectRef.id);
