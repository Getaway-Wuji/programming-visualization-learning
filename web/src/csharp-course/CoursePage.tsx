import { CourseNav, CourseProgress, CourseResume } from '../course-ui/CourseUi';
import { CourseCatalog } from '../course-ui/CourseCatalog';
import { Link, useParams } from 'react-router';
import { useLearning } from '../learning/react';
import { completedLanguageLessons } from '../learning/languages';
import { ReadingEnd } from '../c6-learning/ReadingEnd';
import { chapters, examplePath, lessonPath, practicePath, useBook, Links, Help } from './book';
import { csharpLessonIds } from '../generated/learning-navigation/csharp-ids';
import { csharpExercise, csharpExercises } from './records';
import type { CsharpLesson } from './identities';
const runnableLessons = new Set(Object.values(csharpExercises).map((profile) => profile.lesson));
export default function CoursePage() {
  const { lessonId } = useParams();
  const { state } = useLearning();
  const { resource, loading } = useBook(lessonId);
  if (!resource) return loading;
  const { book, lesson: n, reference } = resource;
  const completed = completedLanguageLessons(state.snapshot, 'csharp');
  const position = chapters.findIndex((item) => item[1] === lessonId);
  const parent = chapters.find((item) => item[4] === n?.parent);
  const children = chapters.filter((item) => item[3] === n?.key);
  return (
    <div className={lessonId ? 'cs-page course-frame' : 'course-frame course-directory'}>
      {lessonId ? <Links /> : <CourseNav language="C#" path="/csharp" reviewLabel="学习复盘" />}
      {!lessonId ? (
        <>
          <header className="course-header">
            <h1 tabIndex={-1}>C# 语言程序设计</h1>
            <Link className="button button-secondary" to="/csharp/workbench">
              打开工作台
            </Link>
          </header>
          <CourseProgress
            count={state.snapshot ? completed.size : undefined}
            total={csharpLessonIds.length}
            label="C# 阅读进度"
          />
          <CourseResume language="csharp" completed={completed} />
          <div className="course-notes">
            <p>{book.scope}</p>
            <p className="muted">{book.sourceNotice}</p>
          </div>
          <section className="course-catalog-panel course-projects">
            <h2>动手学 C#</h2>
            <div className="course-project-links">
              {[
                ['csharp-2-1-3', '为什么显示了 23'],
                ['csharp-2-4-1', '平摊之后还剩多少'],
                ['csharp-3-2-1', '同一份清单的两种视图'],
              ].map(([id, title]) => (
                <Link key={id} to={lessonPath(id)}>
                  {title}
                </Link>
              ))}
              <Link to="/practice?language=csharp">全部练习</Link>
              <Link to={examplePath('csharp-lab2')}>作品 · 社团活动经费清单</Link>
            </div>
          </section>
          <CourseCatalog
            entries={chapters.map(([, id, title, parent, key]) => ({
              id: key,
              parent,
              title,
              to: lessonPath(id),
              runnable: runnableLessons.has(id),
              practice: runnableLessons.has(id),
              completed: completed.has(id),
            }))}
          />
          <Link to={lessonPath('csharp-ref')}>参考文献与来源说明</Link>
        </>
      ) : reference ? (
        <>
          <h1 tabIndex={-1}>参考文献</h1>
          <p>{reference}</p>
        </>
      ) : !n ? (
        <p role="alert">没有找到这一节，请从目录重新选择。</p>
      ) : (
        <>
          <article className="cs-sheet cs-reading">
            {parent && <Link to={lessonPath(parent[1])}>{parent[2]}</Link>}
            <h1 tabIndex={-1}>{n.title}</h1>
            <p className="muted">
              《C#语言程序设计教程》第 2 版 · 印刷第 {n.printed} 页 ·{' '}
              {
                {
                  seen: '可核对正文',
                  partial: '仅有部分正文',
                  'toc-only': '仅见目录，以下为原创讲解',
                }[n.sourceCoverage]
              }
            </p>
            <h2>{n.objective}</h2>
            <p>{n.principle}</p>
            <h2>试着推一遍</h2>
            <p>{n.walkthrough}</p>
            <p>
              <strong>容易出错的地方 </strong>
              {n.misconception}
            </p>
            {n.activity && (
              <>
                <h2>自己解释一下</h2>
                <p>{n.activity.question}</p>
                <p>{n.activity.prompt}</p>
                <textarea aria-label="我的解释" placeholder="在这里试写，离开后不保留" rows={3} />
                <Help book={book} id={n.activity.id} />
              </>
            )}
            {n.example && (
              <>
                <h2>{n.example.title}</h2>
                <p>
                  {n.example.inputRule} {n.example.observe}
                </p>
                <pre>{n.example.source}</pre>
                <Link className="button button-primary" to={examplePath(n.lesson)}>
                  修改并运行示例
                </Link>
              </>
            )}
            <Stages lesson={n} />
            {n.exercise && (
              <p>
                <Link to={practicePath(n.exercise.id)}>独立练习 · {n.exercise.title}</Link>
              </p>
            )}
            {children.map((x) => (
              <Link className="cs-row" key={x[1]} to={lessonPath(x[1])}>
                {x[2]}
              </Link>
            ))}
            <p className="muted">{n.support}</p>
            {n.progress && <ReadingEnd lessonId={n.lesson} language="csharp" />}
          </article>
          <div className="cs-tools">
            {[-1, 1].map((delta) => {
              const row = chapters[position + delta];
              return (
                row && (
                  <Link key={delta} to={lessonPath(row[1])}>
                    {delta === 1 ? '下一节' : '上一节'} · {row[2]}
                  </Link>
                )
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
export function Stages({ lesson }: { lesson: CsharpLesson }) {
  const stages = lesson.path ?? lesson.project?.steps;
  if (!stages) return null;
  return (
    <section>
      <h2>{lesson.project?.title ?? stages[0].title}</h2>
      {stages.map((a, i) => (
        <div className="cs-row" key={a.id}>
          <Link
            to={
              a.exercise ? practicePath(a.exercise) : examplePath(lesson.lesson) + '?step=' + a.id
            }
          >
            {i + 1} · {a.level ?? ['预测', '修改', '补全', '调错', '独立练习'][i]}
            {' · '}
            {a.exercise ? csharpExercise(a.exercise)?.title : a.task}
          </Link>
          {a.transfer && (
            <Link to={practicePath(a.transfer)}>再试试 · {csharpExercise(a.transfer)?.title}</Link>
          )}
        </div>
      ))}
    </section>
  );
}
