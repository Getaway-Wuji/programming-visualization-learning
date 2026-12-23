import { CourseNav, CourseProgress, CourseResume } from '../course-ui/CourseUi';
import { CourseCatalog } from '../course-ui/CourseCatalog';
import { Link, useParams } from 'react-router';
import { useLearning } from '../learning/react';
import { completedLanguageLessons } from '../learning/languages';
import { ReadingEnd } from '../c6-learning/ReadingEnd';
import { chapters, examplePath, lessonPath, practicePath, useBook, Links } from './book';
import { goLessonIds } from '../generated/learning-navigation/go-ids';

import type { GoLesson, Stage } from './identities';
export default function CoursePage() {
  const { lessonId } = useParams();
  const { state } = useLearning();
  const { resource, loading } = useBook(lessonId);
  if (!resource) return loading;
  const { book, lesson: n } = resource;
  const completed = completedLanguageLessons(state.snapshot, 'go');
  const position = chapters.findIndex((item) => item[1] === lessonId);
  const link = (id: string) => {
    const row = chapters.find((c) => c[1] === id);
    return (
      row && (
        <Link key={id} className="go-row" to={lessonPath(id)}>
          {row[4]} {row[2]}
          {row[5] ? ' · 可运行' : ''}
          {completed.has(id) && (
            <span className="course-mode">
              {' '}
              · <span className="course-read">已读</span>
            </span>
          )}
        </Link>
      )
    );
  };
  return (
    <div className={lessonId ? 'go-page course-frame' : 'course-frame course-directory'}>
      {lessonId ? <Links /> : <CourseNav language="Go" path="/go" reviewLabel="学习复盘" />}
      {!lessonId ? (
        <>
          <header className="course-header">
            <h1 tabIndex={-1}>Go 语言程序设计</h1>
            <Link className="button button-secondary" to="/go/workbench">
              打开工作台
            </Link>
          </header>
          <CourseProgress
            count={state.snapshot ? completed.size : undefined}
            total={goLessonIds.length}
            label="Go 阅读进度"
          />
          <CourseResume language="go" completed={completed} />
          <div className="course-notes">
            <p>{book.scope}</p>
            <p className="muted">{book.sourceNotice}</p>
          </div>
          <section className="course-catalog-panel course-projects">
            <h2>动手学 Go</h2>
            <div className="course-project-links">
              <Link to={examplePath('go-ms-1-3')}>第一张计时牌</Link>
              <Link to={lessonPath('go-ms-4-2-3')}>比较数组和切片</Link>
              <Link to={practicePath('go.q14')}>作品 · 操场圈速记录器</Link>
            </div>
            {book.paths.map((p) => (
              <details key={p.title}>
                <summary>{p.title}</summary>
                {p.steps.map((s) => (
                  <Step key={s.id} step={s} />
                ))}
              </details>
            ))}
          </section>
          <CourseCatalog
            entries={chapters.map(([file, id, title, parent, number, exercise]) => ({
              id,
              parent,
              title: number + ' ' + title,
              to: lessonPath(id),
              reference: file === 'appendices.json',
              runnable: !!exercise,
              practice: !!exercise,
              completed: completed.has(id),
            }))}
          />
        </>
      ) : n ? (
        <article className="go-reading" key={n.id}>
          <p>
            {n.mode} · {n.key}
          </p>
          <h1 tabIndex={-1}>
            {n.key} {n.title}
          </h1>
          <p>
            <strong>{n.goal}</strong>
          </p>
          <p>{n.explanation}</p>
          <section className="go-sheet">
            <h2>先在纸上试一遍</h2>
            <p>{n.walkthrough.prompt}</p>
            <details>
              <summary>核对推演</summary>
              {n.walkthrough.result}
            </details>
          </section>
          <h2>容易混淆的地方</h2>
          <p>{n.misconception}</p>
          {n.example && n.exercise ? (
            <>
              <h2>{n.example.title}</h2>
              <pre>{n.example.source}</pre>
              <p>试运行输入</p>
              <pre>{n.example.cases[0].input || '无需输入'}</pre>
              <div className="go-tools">
                <Link className="button button-primary" to={examplePath(n.id)}>
                  运行示例
                </Link>
                <Link to={practicePath(n.exercise.id)}>练习 · {n.exercise.title}</Link>
              </div>
              <p>{n.exercise.prompt}</p>
            </>
          ) : (
            n.activity.task && (
              <>
                <h2>自检</h2>
                <p>{n.activity.task}</p>
                <details>
                  <summary>核对解释</summary>
                  {n.activity.answer}
                </details>
              </>
            )
          )}
          <p>{n.scope}</p>
          <Stages lesson={n} />
          {chapters.filter((x) => x[3] === n.key || x[3] === n.id).map((x) => link(x[1]))}
          {goLessonIds.some((id) => id === n.id) && <ReadingEnd lessonId={n.id} language="go" />}
          <nav aria-label="相邻小节">
            {position > 0 && <>上一节{link(chapters[position - 1][1])}</>}
            {position + 1 < chapters.length && <>下一节{link(chapters[position + 1][1])}</>}
          </nav>
        </article>
      ) : (
        <p role="alert">找不到这一节，请从目录重新进入。</p>
      )}
    </div>
  );
}
function Step({ step: s }: { step: Stage }) {
  const path = examplePath(s.returnTo) + '?step=' + s.id;
  return (
    <section className="go-row">
      <strong>{s.stage}</strong>
      <p>{s.task}</p>
      <div className="go-tools">
        <Link to={path}>动手试试</Link>
        <Link to={lessonPath(s.returnTo)}>回到课文</Link>
      </div>
      <details>
        <summary>核对思路</summary>
        <p>{s.check}</p>
        <p>{s.evidence}</p>
      </details>
    </section>
  );
}
export function Stages({ lesson }: { lesson: GoLesson }) {
  return lesson.path.length ? (
    <details>
      <summary>分步练习与迁移</summary>
      {lesson.path.map((s) => (
        <Step key={s.id} step={s} />
      ))}
    </details>
  ) : null;
}
