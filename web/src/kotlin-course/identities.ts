export type Stage = {
  id: string;
  path: string;
  level: string;
  ref: string;
  action: string;
  evidence: string;
  source?: string;
  returnTo: string;
  check: string;
};
export type KotlinLesson = {
  id: string;
  title: string;
  page: number;
  navigation: string | null;
  number: string | null;
  kind: string;
  goal: string;
  explanation: string;
  prerequisites: string[];
  limit: string;
  example: { worked: string; mode: string };
  activity: { prompt: string; hints: string[]; answer: string; pitfall: string };
  transfer?: { prompt: string; criteria: string };
  demo?: { title: string; source: string; input: string; observe: string };
  practice?: {
    id: string;
    title: string;
    task: string;
    starter: string;
    input: string;
    stdout: string;
    caseCount: number;
    solution: string;
    hints: string[];
  };
  path: Stage[];
};
