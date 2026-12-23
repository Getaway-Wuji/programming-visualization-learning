import { useEffect, useState, type ComponentProps } from 'react';
import { Link, useLocation, useResolvedPath } from 'react-router';
import { useLearning } from '../learning/react';
import { PageLoading } from '../components/PageLoading';
import {
  loadLanguageNavigation,
  readingPosition,
  type LanguageNavigation,
  type TextLanguage,
} from '../learning/languages';
import { requestCardExpansion } from './card-expansion';
import './course-ui.css';

export function CourseOpenLink({ onClick, ...props }: ComponentProps<typeof Link>) {
  const from = useLocation();
  const { pathname, search } = useResolvedPath(props.to, { relative: props.relative });
  const destination = pathname + search;
  return (
    <Link
      {...props}
      onClick={(event) => {
        onClick?.(event);
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          props.reloadDocument ||
          (props.target && props.target !== '_self') ||
          destination === from.pathname + from.search
        ) {
          return;
        }
        const source = event.currentTarget.closest<HTMLElement>(
          '[data-card-expansion-source], [data-card-origin]',
        );
        requestCardExpansion(source ?? event.currentTarget, destination, from.key);
      }}
    />
  );
}

/** Shared course controls keep language pages in the same place without changing learning facts. */
export function CourseNav({
  language,
  path,
  reviewLabel = '判题复盘',
}: {
  language: string;
  path: string;
  reviewLabel?: string;
}) {
  const { pathname } = useLocation();
  const work = ['workbench', 'example', 'practice'].some((part) =>
    pathname.startsWith(`${path}/${part}`),
  );
  const catalog = pathname === path || pathname === `${path}/`;
  return (
    <nav className="course-nav" aria-label={`${language} 学习`}>
      <Link
        to={path}
        className={catalog ? undefined : 'course-return'}
        aria-current={catalog ? 'page' : undefined}
      >
        {catalog ? (
          `${language} 目录`
        ) : (
          <>
            <span className="course-return-arrow">←</span> 返回 {language} 课程目录
          </>
        )}
      </Link>
      <Link to={`${path}/workbench`} aria-current={work ? 'page' : undefined}>
        {language === 'MySQL' ? 'SQL 工作台' : '工作台'}
      </Link>
      <Link
        to={`${path}/review`}
        aria-current={pathname.startsWith(`${path}/review`) ? 'page' : undefined}
      >
        {reviewLabel}
      </Link>
    </nav>
  );
}

export function CourseReturn({ path }: { path: string }) {
  return (
    <nav className="course-reading-return" aria-label="返回课程">
      <Link className="button button-secondary" to={path}>
        <span className="course-return-arrow">←</span> 返回课程目录
      </Link>
    </nav>
  );
}

export function CourseLoadState({
  language,
  failed,
  retry,
}: {
  language: string;
  failed: boolean;
  retry: () => void;
}) {
  return (
    <div className="course-load-state" role={failed ? 'alert' : undefined}>
      {failed ? (
        <>
          暂时无法读取 {language} 课程。 <button onClick={retry}>重试</button>
        </>
      ) : (
        <PageLoading variant="article" label={`正在读取 ${language} 课程`} />
      )}
    </div>
  );
}

export function CourseCatalogHeader({
  query,
  change,
}: {
  query: string;
  change: (query: string) => void;
}) {
  return (
    <header className="course-catalog-header">
      <h2>教材目录</h2>
      <label className="course-search">
        搜索目录
        <input
          type="search"
          value={query}
          onChange={(event) => change(event.target.value)}
          placeholder="输入标题或章节关键词"
        />
      </label>
    </header>
  );
}

export function CourseMode({
  runnable = false,
  practice = false,
  completed = false,
  contains = false,
}: {
  runnable?: boolean;
  practice?: boolean;
  completed?: boolean;
  contains?: boolean;
}) {
  return (
    <span className="course-mode" data-mode={runnable ? 'runnable' : 'reading'}>
      <span>{runnable ? (contains ? '含可运行示例' : '可运行') : '阅读'}</span>
      {practice && <span>{contains ? '含练习' : '有练习'}</span>}
      {completed && <span className="course-read">已读</span>}
    </span>
  );
}

export function CourseProgress({
  count,
  total,
  label,
}: {
  count: number | undefined;
  total: number;
  label: string;
}) {
  return (
    <div className="course-progress">
      <span>{count === undefined ? '正在读取阅读进度' : `已读 ${count} / ${total} 小节`}</span>
      <progress value={count} max={total} aria-label={label} />
    </div>
  );
}

export function CourseNext({
  title,
  to,
  started = false,
  complete = false,
  fillFrom,
}: {
  title: string;
  to: string;
  started?: boolean;
  complete?: boolean;
  fillFrom?: string;
}) {
  return (
    <section className="course-next" aria-label="推荐下一步" data-card-expansion-source>
      <div>
        <p className="course-next-label">
          {complete ? '课程已读完，可继续复习' : started ? '接着学' : '从这里开始'}
        </p>
        <h2>
          <CourseOpenLink to={to}>{title}</CourseOpenLink>
        </h2>
      </div>
      <CourseOpenLink className="button button-primary" to={to}>
        {complete ? '回顾课程' : started ? '继续阅读' : '开始阅读'}
      </CourseOpenLink>
      {fillFrom && (
        <CourseOpenLink className="text-link" to={fillFrom}>
          从头补齐未读
        </CourseOpenLink>
      )}
    </section>
  );
}

export function useCourseNavigation(language: TextLanguage) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    language: TextLanguage;
    value: LanguageNavigation | null;
    failed: boolean;
  }>();
  useEffect(() => {
    let active = true;
    void loadLanguageNavigation(language).then(
      (value) => {
        if (active) setResult({ language, value, failed: false });
      },
      () => {
        if (active) setResult({ language, value: null, failed: true });
      },
    );
    return () => {
      active = false;
    };
  }, [language, attempt]);
  return {
    value: result?.language === language ? result.value : null,
    failed: result?.language === language && result.failed,
    retry: () => {
      setResult(undefined);
      setAttempt((value) => value + 1);
    },
  };
}

export function CourseResume({
  language,
  completed,
}: {
  language: TextLanguage;
  completed: ReadonlySet<string>;
}) {
  const { state } = useLearning();
  const navigation = useCourseNavigation(language);
  if (!navigation.value)
    return navigation.failed ? (
      <p className="course-help" role="alert">
        暂时无法读取下一步。<button onClick={navigation.retry}>重试</button>
      </p>
    ) : (
      <p className="course-help" role="status">
        正在准备下一步…
      </p>
    );
  const { next, firstUnread, started } = readingPosition(
    navigation.value.lessons,
    ([id]) => id,
    completed,
    state.snapshot?.progress ?? [],
  );
  const target = next ?? navigation.value.lessons[0];
  if (!target) return null;
  return (
    <CourseNext
      title={target[1]}
      to={target[2]}
      started={started}
      complete={!next}
      fillFrom={firstUnread !== next ? firstUnread?.[2] : undefined}
    />
  );
}
