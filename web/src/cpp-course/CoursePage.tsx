import { StudioLinks } from '../short-course/Studio';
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
import { useCardExpansion } from '../course-ui/card-expansion';
import { ReadingEnd } from '../c6-learning/ReadingEnd';
import { C6TeachingReading } from '../components/C6TeachingReading';
import { bookTeachingBody } from '../content/book-teaching';
import { useLearning } from '../learning/react';
import { useJavaResource } from '../java/use-resource';
import { isCppProgress, cppExercises } from './identities';
import { loadCppLesson, loadCppManifest } from './repository';
import '../python3/python.css';
import './cpp.css';

const lessonPath = (id: string) => '/cpp/lesson/' + id;
const loadIndex = (_: null, signal: AbortSignal) => loadCppManifest(signal);
const loadDetailedLesson = async (id: string, signal: AbortSignal) => {
  const value = await loadCppLesson(id, signal);
  const lesson = value.lesson;
  const body = await bookTeachingBody(
    'cpp',
    `unit-${String(lesson.group).padStart(2, '0')}`,
    id,
    lesson.title,
    lesson.body,
    signal,
  );
  return { ...value, lesson: { ...lesson, body } };
};

export function CppNav() {
  return <CourseNav language="C++" path="/cpp" />;
}

export function CppLoadState({ failed, retry }: { failed: boolean; retry: () => void }) {
  return <CourseLoadState language="C++" failed={failed} retry={retry} />;
}

export function CppText({ text }: { text: string }) {
  return (
    <>
      {text.split('`').map((part, index) => (index % 2 ? <code key={index}>{part}</code> : part))}
    </>
  );
}

function Catalog() {
  const { state } = useLearning();
  const resource = useJavaResource(null, loadIndex);
  const progress = state.snapshot?.progress.filter(isCppProgress) ?? [];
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
          <h1 tabIndex={-1}>C++ 课程</h1>
        </div>
        <Link className="button button-secondary" to="/cpp/workbench">
          打开工作台
        </Link>
      </header>
      {index ? (
        <>
          <CourseProgress
            count={state.snapshot ? completed.size : undefined}
            total={index.counts.leaves}
            label="C++ 阅读进度"
          />
          {target && (
            <CourseNext
              title={target.title}
              to={lessonPath(target.id)}
              started={started}
              fillFrom={
                firstUnread && firstUnread !== next ? lessonPath(firstUnread.id) : undefined
              }
              complete={!next}
            />
          )}
          <StudioLinks language="cpp" />
          <p>
            这里用 C++ 课程解释器读标准流，只支持单文件教学子集。STL 示例仅供阅读。
            <Link to="/algorithms/case.cpp.insertion-sort">看 C++ 插入排序</Link>{' '}
            使用独立算法引擎和案例数组，不带入课堂代码或输入。
          </p>
          <BookCatalog
            language="cpp"
            catalog={index.catalog}
            exercises={cppExercises}
            completed={completed}
          />
        </>
      ) : (
        <CppLoadState failed={resource.failed} retry={resource.retry} />
      )}
    </>
  );
}

function Lesson({ id }: { id: string }) {
  const resource = useJavaResource(id, loadDetailedLesson);
  const panel = useCardExpansion<HTMLElement>(!!resource.value);
  if (!resource.value) return <CppLoadState failed={resource.failed} retry={resource.retry} />;
  const { index, lesson } = resource.value;
  const parent = index.catalog.find((node) => node.id === lesson.parent);
  const children = index.catalog.filter((node) => node.parent === id);
  const previous = index.catalog[lesson.order - 2];
  const next = index.catalog[lesson.order];
  const example = lesson.example;
  const activity = lesson.activity;
  return (
    <article className="cpp-sheet cpp-reading" ref={panel}>
      {parent && (
        <p className="cpp-muted">
          <Link to={lessonPath(parent.id)}>{parent.title}</Link>
        </p>
      )}
      <h1 tabIndex={-1}>
        {lesson.number} {lesson.title}
      </h1>
      <C6TeachingReading text={lesson.body.join('\n\n')} repeatedTitle={lesson.title} />
      {children.length > 0 && (
        <ul className="cpp-tree">
          {children.map((child) => (
            <li key={child.id}>
              <Link to={lessonPath(child.id)}>
                {child.number} {child.title}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {example && (
        <section className="cpp-section">
          <h2>{example.mode === 'wasm' ? '可运行示例' : '阅读示例'}</h2>
          {example.mode === 'reading' && <p className="cpp-muted">{example.reason}</p>}
          <p>
            <CppText text={example.description} />
          </p>
          {example.source && (
            <pre>
              <code>{example.source}</code>
            </pre>
          )}
          {example.mode === 'reading' ? (
            example.result && (
              <p>
                <CppText text={example.result} />
              </p>
            )
          ) : (
            <>
              <p>
                输入 {example.cases[0].input.values.join(' ')}，输出{' '}
                <code>{example.cases[0].expected.trimEnd()}</code>。
              </p>
              <Link to={'/cpp/example/' + lesson.id}>运行并观察</Link>
            </>
          )}
        </section>
      )}
      {activity && (
        <section className="cpp-section">
          <h2>{activity.mode === 'judge' ? '动手练习' : '理解自检'}</h2>
          <p>
            <CppText text={activity.prompt} />
          </p>
          {activity.mode === 'judge' ? (
            <Link className="button" to={'/cpp/practice/' + activity.profile}>
              打开练习
            </Link>
          ) : (
            <details>
              <summary>核对答案</summary>
              <p>
                <CppText text={activity.answer} />
              </p>
            </details>
          )}
        </section>
      )}
      {lesson.leaf && <ReadingEnd lessonId={lesson.id} language="cpp" />}
      <CourseReturn path="/cpp" />
      <nav className="cpp-page-turn" aria-label="相邻章节">
        {previous && <Link to={lessonPath(previous.id)}>上一节 · {previous.title}</Link>}
        {next && <Link to={lessonPath(next.id)}>下一节 · {next.title}</Link>}
      </nav>
    </article>
  );
}

export default function CppCoursePage() {
  const { lessonId } = useParams();
  return (
    <div className="python-screen cpp-screen">
      <CppNav />
      {lessonId ? <Lesson id={lessonId} /> : <Catalog />}
    </div>
  );
}
