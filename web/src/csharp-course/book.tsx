import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import catalog from '../generated/learning-navigation/csharp-catalog';
import { openBook } from './runtime';
import type { CsharpLesson } from './identities';
import './course.css';

export type Book = Awaited<ReturnType<typeof openBook>>;
export const chapters: readonly (readonly [number, string, string, string | null, string])[] =
  catalog;
export const lessonPath = (id: string) => '/csharp/lesson/' + id;
export const practicePath = (id: string) => '/csharp/practice/' + id;
export const examplePath = (id: string) => '/csharp/example/' + id;
export function useBook(id?: string) {
  const [resource, set] = useState<{
    book: Book;
    lesson?: CsharpLesson;
    reference?: string;
  } | null>(null);
  const [error, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    async function read() {
      const book = await openBook();
      const chapter = chapters.find((x) => x[1] === id)?.[0];
      const lesson = chapter
        ? (await book.chapter(chapter)).lessons.find((n) => n.lesson === id)
        : undefined;
      const reference = id === 'csharp-ref' ? (await book.reference()).note : undefined;
      if (live) set({ book, lesson, reference });
    }
    void read().catch(() => {
      if (live) fail(true);
    });
    return () => {
      live = false;
    };
  }, [id, attempt]);
  return {
    resource,
    loading: error ? (
      <p role="alert">
        课程读取失败，已保存的内容会保留。
        <button
          className="button"
          onClick={() => {
            fail(false);
            retry(attempt + 1);
          }}
        >
          重试
        </button>
      </p>
    ) : (
      <p role="status">正在打开 C# 课程…</p>
    ),
  };
}
export function Links({ lesson }: { lesson?: CsharpLesson }) {
  return (
    <nav className="cs-tools" aria-label="C# 学习">
      <Link to="/csharp">← 返回 C# 课程目录</Link>
      {lesson && <Link to={lessonPath(lesson.lesson)}>{lesson.title}</Link>}
      <Link to="/csharp/workbench">工作台</Link>
      <Link to="/csharp/review">学习复盘</Link>
    </nav>
  );
}
export function Help({
  book,
  id,
  assisted,
}: {
  book: Book;
  id: string;
  assisted?: (level: 'hint' | 'solution') => void;
}) {
  const [attempt] = useState(() => book.attempt(id));
  const [hints, show] = useState<string[]>([]);
  const [answer, reveal] = useState<Awaited<ReturnType<typeof attempt.solution>>>();
  const [error, fail] = useState(false);
  const [pending, wait] = useState(false);
  async function load(full: boolean) {
    wait(true);
    fail(false);
    try {
      if (full) reveal(await attempt.solution());
      else show([...hints, await attempt.hint((hints.length + 1) as 1 | 2 | 3)]);
      assisted?.(full ? 'solution' : 'hint');
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  return (
    <div>
      {hints.map((line, i) => (
        <p key={i}>
          提示 {i + 1} · {line}
        </p>
      ))}
      {!answer && (
        <div className="cs-tools">
          {hints.length < 3 && (
            <button className="text-link" disabled={pending} onClick={() => void load(false)}>
              提示 {hints.length + 1}
            </button>
          )}
          <button className="text-link" disabled={pending} onClick={() => void load(true)}>
            {assisted ? '查看参考解' : '核对解释'}
          </button>
        </div>
      )}
      {answer && (
        <>
          <p>{answer.explanation}</p>
          {answer.reference && <pre>{answer.reference}</pre>}
          {answer.expected && <pre>{answer.expected}</pre>}
        </>
      )}
      {error && <p role="alert">讲解暂时无法读取，请重试。</p>}
    </div>
  );
}
