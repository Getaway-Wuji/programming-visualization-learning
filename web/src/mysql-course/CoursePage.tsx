import { StudioLinks } from '../short-course/Studio';
import { exerciseHints } from './hints';
import { readingPosition } from '../learning/languages';
import { BookCatalog } from '../course-ui/BookCatalog';
import { Link, useParams } from 'react-router';
import {
  CourseNav,
  CourseReturn,
  CourseLoadState,
  CourseProgress,
  CourseNext,
} from '../course-ui/CourseUi';
import { CourseReader } from '../course-ui/CourseReader';
import { ReadingEnd } from '../c6-learning/ReadingEnd';
import { C6TeachingReading } from '../components/C6TeachingReading';
import { bookTeachingBody } from '../content/book-teaching';
import { useLearning } from '../learning/react';
import { useJavaResource } from '../java/use-resource';
import { isMysqlProgress, mysqlExercises } from './identities';
import { loadMysqlLesson, loadMysqlManifest, type MysqlCatalogEntry } from './repository';
import './mysql.css';

const lessonPath = (id: string) => '/mysql/lesson/' + id;
const numbered = (node: MysqlCatalogEntry) => node.number + ' ' + node.title;
const loadIndex = (_: null, signal: AbortSignal) => loadMysqlManifest(signal);
const loadDetailedLesson = async (id: string, signal: AbortSignal) => {
  const value = await loadMysqlLesson(id, signal);
  const lesson = value.lesson;
  const body = await bookTeachingBody(
    'mysql',
    `unit-${String(lesson.group).padStart(2, '0')}`,
    id,
    lesson.title,
    lesson.body,
    signal,
  );
  return { ...value, lesson: { ...lesson, body } };
};
export function MysqlNav() {
  return <CourseNav language="MySQL" path="/mysql" />;
}

export function MysqlLoadState({ failed, retry }: { failed: boolean; retry: () => void }) {
  return <CourseLoadState language="MySQL" failed={failed} retry={retry} />;
}

export function MysqlText({ text }: { text: string }) {
  return (
    <>
      {text.split('`').map((part, index) => (index % 2 ? <code key={index}>{part}</code> : part))}
    </>
  );
}

function Catalog() {
  const { state } = useLearning();
  const resource = useJavaResource(null, loadIndex);
  const progress = state.snapshot?.progress.filter(isMysqlProgress) ?? [];
  const completed = new Set(
    progress.filter((row) => row.eventType === 'lesson.completed').map((row) => row.subjectRef.id),
  );
  const index = resource.value;
  const leaves = index?.catalog.filter((node) => node.leaf) ?? [];
  const { next, firstUnread, started } = readingPosition(
    leaves,
    (node) => node.id,
    completed,
    progress,
  );
  const target = next ?? leaves[0];
  return (
    <>
      <header className="course-header">
        <div>
          <h1 tabIndex={-1}>MySQL 课程</h1>
        </div>
        <Link className="button button-secondary" to="/mysql/workbench">
          打开 SQL 工作台
        </Link>
      </header>
      {index ? (
        <>
          <CourseProgress
            count={state.snapshot ? completed.size : undefined}
            total={index.counts.leaves}
            label="MySQL 阅读进度"
          />
          {target && (
            <CourseNext
              title={numbered(target)}
              to={lessonPath(target.id)}
              started={started}
              fillFrom={
                firstUnread && firstUnread !== next ? lessonPath(firstUnread.id) : undefined
              }
              complete={!next}
            />
          )}
          <StudioLinks language="mysql" />
          <BookCatalog
            language="mysql"
            catalog={index.catalog}
            exercises={mysqlExercises}
            completed={completed}
          />
        </>
      ) : (
        <MysqlLoadState failed={resource.failed} retry={resource.retry} />
      )}
    </>
  );
}
function Lesson({ id }: { id: string }) {
  const resource = useJavaResource(id, loadDetailedLesson);
  if (!resource.value) return <MysqlLoadState failed={resource.failed} retry={resource.retry} />;
  const { index, lesson } = resource.value;
  const parent = index.catalog.find((node) => node.id === lesson.parent);
  const outline = index.catalog
    .filter((node) => node.group === lesson.group)
    .map((node) => ({
      id: node.id,
      parent: node.parent,
      title: numbered(node),
      path: lessonPath(node.id),
    }));
  const previous = index.catalog[lesson.order - 2],
    next = index.catalog[lesson.order];
  const example = lesson.example,
    activity = lesson.activity;
  return (
    <CourseReader outline={outline} current={id} articleClassName="mysql-reading">
      {parent && (
        <p className="mysql-muted">
          <Link to={lessonPath(parent.id)}>{numbered(parent)}</Link>
        </p>
      )}
      <h1 tabIndex={-1}>{numbered(lesson)}</h1>
      <C6TeachingReading text={lesson.body.join('\n\n')} repeatedTitle={lesson.title} />
      {example && (
        <section className="mysql-section">
          <h2>{example.mode === 'wasm' ? '可运行示例' : '阅读示例'}</h2>
          <p>
            <MysqlText text={example.description} />
          </p>
          {example.mode === 'reading' && <p className="mysql-muted">{example.reason}</p>}
          <pre>
            <code>{example.source}</code>
          </pre>
          <p>
            <MysqlText text={example.result} />
          </p>
          {example.mode === 'wasm' && (
            <Link to={'/mysql/example/' + lesson.id}>运行并观察数据库</Link>
          )}
        </section>
      )}
      {activity && (
        <section className="mysql-section">
          <h2>{activity.mode === 'judge' ? '动手练习' : '理解自检'}</h2>
          <p>
            <MysqlText text={activity.prompt} />
          </p>
          {activity.mode === 'judge' ? (
            <Link className="button" to={'/mysql/practice/' + activity.profile}>
              打开练习
            </Link>
          ) : (
            <details>
              <summary>核对答案</summary>
              <p>
                <MysqlText text={activity.answer} />
              </p>
            </details>
          )}
          <details>
            <summary>逐层提示</summary>
            {(activity.mode === 'judge'
              ? exerciseHints(activity.profile, activity.hints)
              : activity.hints
            ).map((hint, at) => (
              <details key={hint}>
                <summary>提示 {at + 1}</summary>
                <p>
                  <MysqlText text={hint} />
                </p>
              </details>
            ))}
          </details>
        </section>
      )}
      {lesson.leaf && <ReadingEnd lessonId={lesson.id} language="mysql" />}
      <CourseReturn path="/mysql" />
      <nav className="mysql-page-turn" aria-label="相邻章节">
        {previous && <Link to={lessonPath(previous.id)}>上一节 · {numbered(previous)}</Link>}
        {next && <Link to={lessonPath(next.id)}>下一节 · {numbered(next)}</Link>}
      </nav>
    </CourseReader>
  );
}
export default function MysqlCoursePage() {
  const { lessonId } = useParams();
  return (
    <div className="python-screen mysql-screen mysql-course-page">
      <MysqlNav />
      {lessonId ? <Lesson key={lessonId} id={lessonId} /> : <Catalog />}
    </div>
  );
}
