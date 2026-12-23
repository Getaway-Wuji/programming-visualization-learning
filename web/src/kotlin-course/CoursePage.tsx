import { CourseNav, CourseProgress, CourseResume } from '../course-ui/CourseUi';
import { CourseCatalog } from '../course-ui/CourseCatalog';
import { Link, useParams } from 'react-router';
import { useLearning } from '../learning/react';
import { completedLanguageLessons } from '../learning/languages';
import { ReadingEnd } from '../c6-learning/ReadingEnd';
import { chapters, examplePath, lessonPath, practicePath, useBook, Links } from './book';
import { kotlinLessonIds } from '../generated/learning-navigation/kotlin-ids';

import type { KotlinLesson, Stage } from './identities';
export default function CoursePage() {
  const { lessonId } = useParams();
  const { state } = useLearning();
  const { resource, loading } = useBook(lessonId);
  if (!resource) return loading;
  const { book, lesson: n } = resource;
  const completed = completedLanguageLessons(state.snapshot, 'kotlin');
  const position = chapters.findIndex((item) => item[1] === lessonId);
  const link = (id: string) => {
    const row = chapters.find((c) => c[1] === id);
    return (
      row && (
        <Link key={id} className="kotlin-row" to={lessonPath(id)}>
          {row[2]}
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
    <div className={lessonId ? 'kotlin-page course-frame' : 'course-frame course-directory'}>
      {lessonId ? <Links /> : <CourseNav language="Kotlin" path="/kotlin" reviewLabel="学习复盘" />}
      {!lessonId ? (
        <>
          <header className="course-header">
            <h1 tabIndex={-1}>Kotlin 从小白到大牛</h1>
            <Link className="button button-secondary" to="/kotlin/workbench">
              打开工作台
            </Link>
          </header>
          <CourseProgress
            count={state.snapshot ? completed.size : undefined}
            total={kotlinLessonIds.length}
            label="Kotlin 阅读进度"
          />
          <CourseResume language="kotlin" completed={completed} />
          <div className="course-notes">
            <p>{book.scope}</p>
            <p className="muted">{book.sourceNotice}</p>
          </div>
          <section className="course-catalog-panel course-projects">
            <h2>动手学 Kotlin</h2>
            <div className="course-project-links">
              <Link to={examplePath('kotlin-lesson-096')}>试试空值判断</Link>
              <Link to={lessonPath('kotlin-lesson-272')}>理解可变列表</Link>
              <Link to={practicePath('kotlin-lesson-272.exercise')}>作品 · 图书借阅提醒器</Link>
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
            entries={chapters.map(([, id, title, parent, kind, exercise]) => ({
              id,
              parent,
              title,
              to: lessonPath(id),
              reference: kind === 'reference',
              runnable: !!exercise,
              practice: !!exercise,
              completed: completed.has(id),
            }))}
          />
        </>
      ) : n ? (
        <article className="kotlin-reading" key={n.id}>
          <p>
            第 {n.page} 页 ·{' '}
            {n.kind === 'reference'
              ? '书前资料'
              : n.kind === 'explain'
                ? '导读'
                : n.demo
                  ? '动手实践'
                  : '阅读与自检'}
            {n.navigation && n.navigation !== n.number && ' · 导航号 ' + n.navigation}
          </p>
          <h1 tabIndex={-1}>{n.title}</h1>
          {n.kind !== 'reference' && (
            <>
              {n.prerequisites.length > 0 && (
                <details>
                  <summary>建议先读</summary>
                  {n.prerequisites.map(link)}
                </details>
              )}
              <h2>{n.goal}</h2>
              <p>{n.explanation}</p>
              <section className="kotlin-sheet">
                <h2>{n.example.mode}</h2>
                <p>{n.example.worked}</p>
              </section>
              <h2>容易混淆的地方</h2>
              <p>{n.activity.pitfall}</p>
              <h2>想一想</h2>
              <p>{n.activity.prompt}</p>
              {n.activity.hints.map((h, i) => (
                <details key={i}>
                  <summary>提示 {i + 1}</summary>
                  {h}
                </details>
              ))}
              <details>
                <summary>核对解释</summary>
                {n.activity.answer}
              </details>
              {n.demo && n.practice && (
                <>
                  <h2>{n.demo.title}</h2>
                  <pre>{n.demo.source}</pre>
                  <p>{n.demo.observe}</p>
                  <p>试运行输入</p>
                  <pre>{n.demo.input || '没有输入行'}</pre>
                  <div className="kotlin-tools">
                    <Link className="button button-primary" to={examplePath(n.id)}>
                      运行示例
                    </Link>
                    <Link to={practicePath(n.practice.id)}>练习 · {n.practice.title}</Link>
                  </div>
                  <p>{n.practice.task}</p>
                </>
              )}
              {n.transfer && (
                <details>
                  <summary>章末迁移</summary>
                  <p>{n.transfer.prompt}</p>
                  <details>
                    <summary>核对思路</summary>
                    {n.transfer.criteria}
                  </details>
                </details>
              )}
              <p>{n.limit}</p>
              <Stages lesson={n} />
            </>
          )}
          {chapters.filter((x) => x[3] === n.id).map((x) => link(x[1]))}
          {kotlinLessonIds.some((id) => id === n.id) && (
            <ReadingEnd lessonId={n.id} language="kotlin" />
          )}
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
    <section className="kotlin-row" data-step={s.id}>
      <strong>{s.level}</strong>
      <p>{s.action}</p>
      <div className="kotlin-tools">
        <Link to={path}>动手试试</Link>
        <Link to={lessonPath(s.returnTo)}>回到课文</Link>
      </div>
      <details>
        <summary>核对思路</summary>
        <p>{s.check}</p>
      </details>
    </section>
  );
}
export function Stages({ lesson }: { lesson: KotlinLesson }) {
  return lesson.path.length ? (
    <details>
      <summary>分步练习与迁移</summary>
      {lesson.path.map((s) => (
        <Step key={s.id} step={s} />
      ))}
    </details>
  ) : null;
}
