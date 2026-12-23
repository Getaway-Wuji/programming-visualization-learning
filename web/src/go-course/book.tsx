import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import catalog from '../generated/learning-navigation/go-catalog';
import { openBook } from './runtime';
import type { GoLesson } from './identities';
import './course.css';

export type Book = Awaited<ReturnType<typeof openBook>>;
export const chapters: readonly (readonly [
  string,
  string,
  string,
  string | null,
  string,
  string | null,
])[] = catalog;
export const lessonPath = (id: string) => '/go/lesson/' + id;
export const practicePath = (id: string) => '/go/practice/' + id;
export const examplePath = (id: string) => '/go/example/' + id;
export function useBook(id?: string) {
  const [resource, set] = useState<{
    book: Book;
    lesson?: GoLesson;
    requested?: string;
  } | null>(null);
  const [error, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    async function read() {
      const book = await openBook();
      const chapter = chapters.find((x) => x[1] === id)?.[0];
      const lesson = chapter && id ? await book.chapter(chapter, id) : undefined;
      if (live) set({ book, lesson, requested: id });
    }
    void read().catch(() => {
      if (live) fail(true);
    });
    return () => {
      live = false;
    };
  }, [id, attempt]);
  return {
    resource: resource?.requested === id ? resource : null,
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
      <p role="status">正在打开 Go 课程…</p>
    ),
  };
}
export function Links({ lesson }: { lesson?: GoLesson }) {
  return (
    <nav className="go-tools" aria-label="Go 学习">
      <Link to="/go">← 返回 Go 课程目录</Link>
      {lesson && <Link to={lessonPath(lesson.lesson)}>{lesson.title}</Link>}
      <Link to="/go/workbench">工作台</Link>
      <Link to="/go/review">学习复盘</Link>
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
        <div className="go-tools">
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
        </>
      )}
      {error && <p role="alert">讲解暂时无法读取，请重试。</p>}
    </div>
  );
}
