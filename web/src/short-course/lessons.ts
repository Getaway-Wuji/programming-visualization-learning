export type Vector = [input: string, output: string];
export interface Task {
  title: string;
  goal: string;
  source: string;
  hints: [string, string, string];
  checks: Vector[];
  input?: string;
  scaffold?: string;
  observe?: string;
}
export const task = (
  title: string,
  goal: string,
  source: string,
  checks: Vector[],
  hints: Task['hints'],
  extras?: Partial<Task>,
): Task => ({ title, goal, source, checks, hints, ...extras });
