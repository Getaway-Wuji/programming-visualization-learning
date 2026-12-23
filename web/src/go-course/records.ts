import type { Progress, Receipt, Ref } from '../storage/model';
import { stageDocuments, goLessonIds, goProfiles } from '../generated/learning-navigation/go-ids';

export const goPackageRef = { id: 'content.go.ms-cn', version: '1.0.0' } as const;
export const goFreeDocument = 'go.document.free';
const lessons = new Set<string>(goLessonIds);
const runnableLessons = new Set<string>(Object.values(goProfiles).map((p) => p.lesson));
export const goExercises: Readonly<
  Record<
    string,
    { lesson: string; title: string; groups: number; profile: string; review: readonly number[] }
  >
> = goProfiles;
export const goExercise = (id: string) =>
  Object.hasOwn(goExercises, id) ? goExercises[id] : undefined;
export const isGoLesson = (id: string) => lessons.has(id);
export const isGoDocument = (id: string) =>
  (stageDocuments as readonly string[]).includes(id) ||
  id === goFreeDocument ||
  Boolean(goExercise(id)) ||
  runnableLessons.has(id);
export const isGoPackage = (ref: Ref) =>
  ref.id === goPackageRef.id && ref.version === goPackageRef.version;
export const isGoSubject = (event: string, id: string) =>
  event.startsWith('lesson.')
    ? isGoLesson(id)
    : event.startsWith('exercise.') && Boolean(goExercise(id));
export const isGoProgress = (row: Progress | Receipt) =>
  row.subjectRef.version === '1.0.0' &&
  row.learningRevision === 1 &&
  row.packageRef !== null &&
  isGoPackage(row.packageRef) &&
  isGoSubject(row.eventType, row.subjectRef.id);
