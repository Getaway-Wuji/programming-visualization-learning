import { useEffect, useState, type Ref } from 'react';
import { Link } from 'react-router';
import { useLearning } from './react';
import { CourseOpenLink } from '../course-ui/CourseUi';
import { Icon } from '../components/Icon';
import {
  completedLanguageLessons,
  languages,
  readingPosition,
  loadLanguageNavigation,
  type LanguageNavigation,
  type TextLanguage,
} from './languages';

export function ReadingProgress({
  label,
  count,
  total,
}: {
  label: string;
  count: number | undefined;
  total: number;
}) {
  return (
    <>
      <div className="home-progress-heading">
        <span>
          <Icon name="book" />
          阅读进度
        </span>
        <span className="muted">
          {count === undefined
            ? '正在确认学习进度'
            : `${count} / ${total} 个小节${label === 'C' ? '已完成' : '已阅读'}`}
        </span>
      </div>
      {count !== undefined && (
        <progress value={count} max={total} aria-label={`${label} 课程完成进度`} />
      )}
    </>
  );
}

export function LanguageStudyCard({
  language,
  panelRef,
}: {
  language: TextLanguage;
  panelRef?: Ref<HTMLElement>;
}) {
  const { state } = useLearning();
  const [resource, setResource] = useState<{
    language: TextLanguage;
    index?: LanguageNavigation;
    failed?: boolean;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    void loadLanguageNavigation(language).then(
      (index) => {
        if (alive) setResource({ language, index });
      },
      () => {
        if (alive) setResource({ language, failed: true });
      },
    );
    return () => {
      alive = false;
    };
  }, [language, attempt]);
  const metadata = languages.find((item) => item.id === language)!;
  const index = resource?.language === language ? resource.index : undefined;
  const completed = completedLanguageLessons(state.snapshot, language);
  const { next, firstUnread, started } = readingPosition(
    index?.lessons ?? [],
    ([id]) => id,
    completed,
    state.snapshot?.progress ?? [],
  );
  return (
    <section
      className="card c6-next-section"
      aria-label={`${metadata.label} 继续学习`}
      data-card-expansion-source
      ref={panelRef}
    >
      <ReadingProgress
        label={metadata.label}
        count={state.snapshot ? completed.size : undefined}
        total={index?.lessons.length ?? metadata.total}
      />
      {index ? (
        <>
          <h2>{next?.[1] ?? '本语言小节已全部阅读'}</h2>
          <CourseOpenLink className="button button-primary" to={next?.[2] ?? metadata.directory}>
            {next ? (started ? '继续阅读' : '开始阅读') : '回顾课程'}
          </CourseOpenLink>
        </>
      ) : resource?.language === language && resource.failed ? (
        <>
          <p role="alert">学习导航暂时无法读取，已有进度保留。</p>
          <button
            className="button button-secondary"
            onClick={() => {
              setResource(null);
              setAttempt((value) => value + 1);
            }}
          >
            重试导航
          </button>
        </>
      ) : (
        <p role="status">正在读取学习导航…</p>
      )}
      <div className="c6-home-practice-shortcuts inline-actions">
        {firstUnread && firstUnread !== next && (
          <Link className="text-link" to={firstUnread[2]}>
            从最早未读处补齐
          </Link>
        )}
        <Link className="text-link" to={metadata.directory}>
          查看目录
        </Link>
        <Link className="text-link" to={metadata.workbench}>
          打开工作台
        </Link>
        <Link className="text-link" to={metadata.review}>
          查看判题复盘
        </Link>
      </div>
    </section>
  );
}
