import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { BugCatalogLink } from '../bugs/BugCatalogLink';
import { Breadcrumbs, PageHeading, StatePanel } from '../components/Ui';
import { PageLoading } from '../components/PageLoading';
import { C6TeachingReading } from '../components/C6TeachingReading';
import { bookTeachingBody } from '../content/book-teaching';
import { CourseNext, CourseOpenLink, CourseProgress, CourseReturn } from '../course-ui/CourseUi';
import { CourseReader } from '../course-ui/CourseReader';
import { requestCardExpansion, useCardExpansion } from '../course-ui/card-expansion';
import { LearningSaveStatus, useLearning } from '../learning/react';
import { DailyGoalSummary } from '../learning/goal-components';
import { homeOptions, selectedHomeLanguage, type Destination } from '../learning/home-next';
import { useReviews } from '../review-scheduler/react';
import { reviewGroups } from '../review-scheduler/model';
import { HomePanel, homePanels } from '../learning/HomePanel';
import { CourseCatalog } from '../course-ui/CourseCatalog';
import type { C6TeachingChunk, C6TeachingNode } from '../content/c6-teaching-types';
import type { C6LearningIndex } from './index';
import './course.css';
import { C6KnowledgeOverview } from './Knowledge';
import { ReadingEnd } from './ReadingEnd';
import { languages, readingPosition } from '../learning/languages';
import { LanguageStudyCard, ReadingProgress } from '../learning/LanguageStudyCard';
import { Icon } from '../components/Icon';
import { paths } from '../navigation';
import { HomeExample, homeExamples } from './HomeExample';
import './home.css';

export function C6Boundary({ children }: { children: ReactNode }) {
  const { state, service } = useLearning();
  if (state.c6?.status === 'failed')
    return (
      <StatePanel
        kind="error"
        title="课程暂时无法读取"
        description="请检查连接后重试，课程资源校验通过后才能开始学习。"
      >
        <button className="button button-primary" onClick={() => void service.start()}>
          重试读取
        </button>
      </StatePanel>
    );
  if (state.c6?.status !== 'ready' || !state.c6.index || !state.c6.manifest)
    return <PageLoading variant="article" label="正在读取 C 语言课程目录" />;
  return children;
}
export function c6NodePath(index: C6LearningIndex, nodeId: string): string {
  const lesson = index.lessons.find((l) => l[1] === `node.${nodeId}`);
  return lesson ? `/lessons/${lesson[0]}` : `/courses/${nodeId}`;
}
export function C6LegacyLink({ id }: { id: string }) {
  const { state } = useLearning();
  const index = state.c6!.index!;
  const related = index.legacyLinks.find((l) => l.fromRef.id === id)?.relatedSourceNodeRef?.id;
  const node = state.c6!.manifest!.nodes.find((n) => `node.${n.id}` === related);
  return (
    <StatePanel
      kind="empty"
      title="课程内容已更新"
      description="这个地址属于旧课程。请从新版教材继续学习。"
    >
      {node && (
        <Link className="button button-primary" to={c6NodePath(index, node.id)}>
          阅读相关章节：{node.titleDisplay}
        </Link>
      )}
      <Link className="button button-secondary" to="/courses">
        打开课程目录
      </Link>
    </StatePanel>
  );
}
export function C6HomePage() {
  return (
    <C6Boundary>
      <Home />
    </C6Boundary>
  );
}
function useC6ReadingPosition() {
  const { state } = useLearning();
  const index = state.c6!.index!;
  const completed = new Set(
    state.projection?.lessons.filter((lesson) => lesson.completed).map((lesson) => lesson.id),
  );
  const position = readingPosition(
    index.lessons,
    ([id]) => id,
    completed,
    state.snapshot?.progress ?? [],
  );
  const target = position.next ?? index.lessons[0];
  const title = state.c6!.manifest!.nodes.find(
    (node) => `node.${node.id}` === target?.[1],
  )?.titleDisplay;
  return { ...position, target, title, completed: completed.size, total: index.lessons.length };
}

function Home() {
  const { state, service } = useLearning();
  const epoch = state.sessionEpoch;
  const [custom, setCustom] = useState<{ epoch: number; at: string }>();
  useEffect(() => {
    const context = service.editorHistoryContext();
    if (!context) return;
    let active = true;
    void service.customDraft(context).then(
      (draft) => {
        if (active && draft) setCustom({ epoch, at: draft.updatedAt });
      },
      () => {
        /* The workbench handles unreadable custom drafts. */
      },
    );
    return () => {
      active = false;
    };
  }, [epoch, service, state.snapshot?.meta.generation]);
  const location = useLocation();
  const [search, setSearch] = useSearchParams();
  const studyPanel = useCardExpansion<HTMLElement>();
  const requested = search.get('panel');
  const panel =
    requested && Object.hasOwn(homePanels, requested)
      ? (requested as keyof typeof homePanels)
      : null;
  const recent = homeOptions(state, custom?.epoch === epoch ? custom.at : undefined);
  const key = 'study.home.language.' + state.snapshot?.meta.generation;
  let stored = null;
  try {
    stored = sessionStorage.getItem(key);
  } catch {
    /* URL selection still works */
  }
  const selectedLanguage = selectedHomeLanguage(search.get('language'), stored, recent);
  const { completed, total, started, next, firstUnread, title } = useC6ReadingPosition();
  const isC = selectedLanguage.id === 'c';
  const { state: plan } = useReviews();
  const due =
    plan.today &&
    plan.status === 'ready' &&
    reviewGroups(plan.rows, plan.today).due.some((c) => c.packageRef.id === 'content.c.primer6');
  const saved = recent.options.find((o) => o.language === selectedLanguage.id);
  const unavailable = state.temporary || state.status === 'readonly' || state.status === 'conflict';
  const lastRead = state.snapshot?.progress
    .filter((p) => p.eventType.startsWith('lesson.') && p.subjectRef.id.startsWith('lesson.c6.'))
    .map((p) => p.lastAt)
    .sort()
    .at(-1);
  let choice: Destination | undefined = saved;
  if (
    isC &&
    started &&
    (!saved || (!saved.to.startsWith('/c6/projects/') && lastRead && lastRead > saved.at))
  ) {
    choice = next
      ? {
          to: '/lessons/' + next[0],
          action: '接着读',
          reason: '按教材顺序，下一处未读内容是「' + title + '」。',
        }
      : { to: '/courses', action: '回看目录', reason: '全书小节已读完，可以按章节回顾。' };
  }
  if (isC && due && !saved)
    choice = { to: '/notebook', action: '打开复习', reason: '今天有到期的复习卡。' };
  if (unavailable)
    choice = {
      to: selectedLanguage.directory,
      action: '浏览课程',
      reason: '本机档案暂时不能写入。可以先浏览课程，请另存正在修改的代码。',
    };
  const intro = isC && !choice;
  const panelSearch = (value?: string) => {
    const params = new URLSearchParams(search);
    if (value) params.set('panel', value);
    else params.delete('panel');
    return params;
  };
  return (
    <div className="c6-course-page study-home">
      <section className="home-hero">
        <div className="home-hero-copy">
          <h1 tabIndex={-1}>学习 {selectedLanguage.label}</h1>
          <p className="page-description" data-testid={choice ? 'home-reason' : undefined}>
            {choice?.reason ?? homeExamples[selectedLanguage.id].intro}
          </p>
          <div className="home-hero-actions">
            {choice && (
              <Link className="button button-primary" data-testid="home-resume" to={choice.to}>
                <Icon name="play" />
                {choice.action}
              </Link>
            )}
            {intro && (
              <Link className="button button-primary" to="/c6/start">
                <Icon name="play" />
                试算两笔开销
              </Link>
            )}
            {choice?.to !== selectedLanguage.directory && (
              <Link
                className={isC || choice ? 'button home-demo-action' : 'button button-primary'}
                to={selectedLanguage.directory}
              >
                浏览课程
                <Icon name="arrow" />
              </Link>
            )}
            {!isC && choice?.to !== selectedLanguage.workbench && (
              <Link className="button home-demo-action" to={selectedLanguage.workbench}>
                <Icon name="code" />
                打开工作台
              </Link>
            )}
          </div>
          {selectedLanguage.id === 'c' && (
            <div className="home-start-paths">
              {choice && choice.to !== '/c6/start' && (
                <Link className="text-link" to="/c6/start">
                  试算两笔开销
                </Link>
              )}
              <Link className="text-link" to="/lessons/lesson.c6.s1.1">
                <Icon name="book" />
                跟着教材学
              </Link>
              <Link className="text-link" to="/c6/conditions">
                <Icon name="target" />
                我想看懂一道题
              </Link>
            </div>
          )}
        </div>
        <HomeExample language={selectedLanguage.id} />
      </section>
      <section className="home-languages" aria-label="选择学习语言">
        <h2>选择学习语言</h2>
        <ul>
          {languages.map((language) => (
            <li key={language.id}>
              <button
                type="button"
                data-language={language.id}
                aria-label={language.label}
                aria-describedby={`home-language-${language.id}`}
                aria-pressed={selectedLanguage.id === language.id}
                onClick={(event) => {
                  const next = new URLSearchParams(search);
                  next.set('language', language.id);
                  try {
                    if (state.snapshot) sessionStorage.setItem(key, language.id + '|' + recent.at);
                  } catch {
                    /* optional preference */
                  }
                  if (selectedLanguage.id !== language.id)
                    requestCardExpansion(
                      event.currentTarget,
                      `/?${next.toString()}`,
                      location.key,
                      {
                        revealTarget: event.detail > 0,
                      },
                    );
                  setSearch(next, { replace: true });
                }}
              >
                <span className="home-language-name">
                  {language.label}
                  {selectedLanguage.id === language.id && <Icon name="check" />}
                </span>
                <span className="home-language-detail" id={`home-language-${language.id}`}>
                  {homeExamples[language.id].topic}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <div className="c6-home-columns">
        {selectedLanguage.id !== 'c' ? (
          <LanguageStudyCard language={selectedLanguage.id} panelRef={studyPanel} />
        ) : (
          <section
            className="card c6-next-section"
            aria-labelledby="c6-next-title"
            data-card-expansion-source
            ref={studyPanel}
          >
            <ReadingProgress
              label="C"
              count={state.projection ? completed : undefined}
              total={total}
            />
            <h2 id="c6-next-title">{next ? title : '全书小节已完成'}</h2>
            {next ? (
              <CourseOpenLink className="button button-primary" to={`/lessons/${next[0]}`}>
                {started ? '继续阅读' : '开始阅读'}
              </CourseOpenLink>
            ) : (
              <Link className="button button-primary" to="/courses">
                回顾全书
              </Link>
            )}
            <Link className="text-link" to="/courses">
              查看课程目录
            </Link>
            {firstUnread && firstUnread !== next && (
              <Link className="text-link" to={'/lessons/' + firstUnread[0]}>
                从最早未读处补齐
              </Link>
            )}
            <div className="c6-home-practice-shortcuts">
              <h3>动手练习</h3>
              <div className="inline-actions">
                <Link className="text-link" to="/practice">
                  进入练习 →
                </Link>
                <Link className="text-link" to={paths.algorithmLab('bubble')}>
                  试试冒泡排序（C++）
                </Link>
                <Link className="text-link" to="/custom-code">
                  打开工作台
                </Link>
                <Link className="text-link" to="/bugs">
                  Bug 修复闯关 →
                </Link>
              </div>
            </div>
          </section>
        )}
        <div className="card c6-goal-section">
          <DailyGoalSummary language={selectedLanguage.id} />
          <p className="inline-actions">
            <Link className="text-link" to={{ search: panelSearch('goals').toString() }}>
              设置每日目标
            </Link>
            <Link className="text-link" to={{ search: panelSearch('history').toString() }}>
              查看打卡历史
            </Link>
          </p>
        </div>
      </div>
      <section className="card c6-course-switcher" aria-label="其他课程">
        <h2>课程与复盘</h2>
        <div className="inline-actions">
          <Link className="text-link" to={selectedLanguage.directory}>
            <Icon name="book" />
            {selectedLanguage.label} 课程目录
          </Link>
          <Link className="text-link" to={selectedLanguage.workbench}>
            <Icon name="terminal" />
            {selectedLanguage.label} 工作台
          </Link>
          <Link className="text-link" to={selectedLanguage.review}>
            <Icon name="refresh" />
            {selectedLanguage.label} 学习复盘
          </Link>
          <Link className="text-link" to="/notebook">
            <Icon name="layers" />
            全部语言复盘入口
          </Link>
        </div>
      </section>
      {selectedLanguage.id === 'c' && <C6KnowledgeOverview />}
      <LearningSaveStatus />
      {panel && (
        <HomePanel
          key={panel}
          panel={panel}
          dismiss={() => setSearch(panelSearch(), { replace: true })}
        />
      )}
    </div>
  );
}
export function C6CoursePage() {
  const { chapterId } = useParams();
  return <C6Boundary>{chapterId ? <SourcePage nodeId={chapterId} /> : <Directory />}</C6Boundary>;
}

function C6CourseNav({ directory = false }: { directory?: boolean }) {
  return (
    <nav className="course-nav" aria-label="C 语言学习">
      <Link
        to="/courses"
        className={directory ? undefined : 'course-return'}
        aria-current={directory ? 'page' : undefined}
      >
        {directory ? (
          'C 语言目录'
        ) : (
          <>
            <span className="course-return-arrow">←</span> 返回课程目录
          </>
        )}
      </Link>
      <Link to="/practice">课程练习</Link>
      <Link to="/custom-code">工作台</Link>
    </nav>
  );
}

const learningPaths = [
  { group: '首次实验', items: [['/c6/start', '试算两笔开销']] },
  {
    group: '动手课',
    items: [
      ['/c6/basics/C01', '输出与换行'],
      ['/c6/basics/C02', '变量与值复制'],
      ['/c6/basics/C03', '读入一个整数'],
      ['/c6/basics/C04', '整数运算'],
      ['/c6/conditions', '60 分算及格吗？'],
      ['/c6/basics/C06', 'for 循环'],
      ['/c6/basics/C07', 'while 倒计时'],
      ['/c6/basics/C08', '数组与下标'],
      ['/c6/basics/C09', '函数与返回'],
      ['/c6/basics/C10', '指针与写回'],
    ],
  },
  {
    group: '作品',
    items: [
      ['/c6/projects/P01.1', '匿名成绩管理'],
      ['/c6/projects/P02.1', '校园收银单'],
      ['/c6/projects/P03.1', '有限次猜数'],
    ],
  },
] as const;

function Directory() {
  const { state } = useLearning();
  const { nodes, counts } = state.c6!.manifest!;
  const lessons = new Map(state.c6!.index!.lessons.map((lesson) => [lesson[1], lesson]));
  const progress = new Map(state.projection?.lessons.map((lesson) => [lesson.id, lesson]));
  const { next, firstUnread, target, title, started, completed } = useC6ReadingPosition();
  return (
    <div className="python-screen c6-course-page">
      <C6CourseNav directory />
      <header className="course-header">
        <h1 tabIndex={-1}>课程目录</h1>
        <Link className="button button-secondary" to="/practice">
          进入练习
        </Link>
      </header>
      <CourseProgress
        count={state.projection ? completed : undefined}
        total={counts.lessons}
        label="C 课程完成进度"
      />
      {target && title && (
        <CourseNext
          title={title}
          to={`/lessons/${target[0]}`}
          started={started}
          complete={!next}
          fillFrom={firstUnread && firstUnread !== next ? `/lessons/${firstUnread[0]}` : undefined}
        />
      )}
      <nav className="course-paths" aria-label="C 语言动手实践">
        {learningPaths.map(({ group, items }) => (
          <div key={group}>
            <strong>{group}</strong>
            <div>
              {items.map(([to, title]) => (
                <Link key={to} to={to} aria-label={`${group} · ${title}`}>
                  {title}
                </Link>
              ))}
            </div>
          </div>
        ))}
      </nav>
      <CourseCatalog
        rootClassName="c6-node-list"
        sections={[
          { id: 'chapters', title: '正文章节' },
          { id: 'reference', title: '参考资料' },
        ]}
        entries={nodes.map((node) => {
          const reference = node.chunkId === 'chA' || node.chunkId === 'chB';
          const lesson = lessons.get('node.' + node.id);
          const current = lesson && progress.get(lesson[0]);
          const practice = !!lesson?.[5].length;
          return {
            id: node.id,
            parent: node.parentId ?? (reference ? 'reference' : 'chapters'),
            title: node.titleDisplay,
            to: lesson ? '/lessons/' + lesson[0] : '/courses/' + node.id,
            reference,
            runnable: practice,
            practice,
            completed: current?.completed,
            progress: current?.completed
              ? '已完成'
              : current?.studyConfirmed
                ? '已阅读 · 待练习'
                : current?.started
                  ? '阅读中'
                  : undefined,
          };
        })}
        emptyMessage="没有匹配章节，请换一个关键词。"
        afterTree={<BugCatalogLink />}
      />
    </div>
  );
}
export function C6LessonPage() {
  const { lessonId = '' } = useParams();
  const { state } = useLearning();
  const lesson = state.c6?.index?.lessons.find((l) => l[0] === lessonId);
  return (
    <C6Boundary>
      {lesson ? <SourcePage nodeId={lesson[1].slice(5)} /> : <C6LegacyLink id={lessonId} />}
    </C6Boundary>
  );
}
function SourcePage({ nodeId }: { nodeId: string }) {
  const { state, service } = useLearning();
  const nav = state.c6!.manifest!.nodes.find((n) => n.id === nodeId);
  const [loaded, setLoaded] = useState<{
    key: string;
    node: C6TeachingNode;
    chunk: C6TeachingChunk;
  } | null>(null);
  const [failed, setFailed] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!nav) return;
    const abort = new AbortController();
    void service
      .courseRepository()
      .loadChunk(nav.chunkId, abort.signal)
      .then(async (chunk) => {
        const node = chunk.nodes.find((n) => n.sourceNodeId === nodeId);
        if (!node) throw Error('missing node');
        const body = await bookTeachingBody(
          'c',
          nav.chunkId,
          nodeId,
          node.titleDisplay,
          [node.body],
          abort.signal,
        );
        if (!abort.signal.aborted) {
          setLoaded({ key: nodeId, node: { ...node, body: body.join('\n\n') }, chunk });
          setFailed('');
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(nodeId);
      });
    return () => abort.abort();
  }, [service, nodeId, nav, attempt]);
  if (!nav) return <C6LegacyLink id={nodeId} />;
  const index = state.c6!.index!,
    manifest = state.c6!.manifest!;
  const node = loaded?.key === nodeId ? loaded.node : null;
  const chunk = loaded?.key === nodeId ? loaded.chunk : null;
  const lesson = index.lessons.find((l) => l[1] === `node.${nodeId}`);
  const parent = manifest.nodes.find((n) => n.id === nav.parentId);
  const outline = manifest.nodes
    .filter((entry) => entry.chunkId === nav.chunkId)
    .map((entry) => ({
      id: entry.id,
      parent: entry.parentId,
      title: entry.titleDisplay,
      path: c6NodePath(index, entry.id),
    }));
  const currentAt = index.lessons.findIndex((l) => l[0] === lesson?.[0]);
  const next = currentAt >= 0 ? index.lessons[currentAt + 1] : null;
  const guides =
    chunk?.activities.filter(
      (a) => a.sourceNodeRef.id === `node.${nodeId}` && a.kind === 'source-design-guide',
    ) ?? [];
  return (
    <div className="python-screen c6-course-page">
      <C6CourseNav />
      <CourseReader
        outline={outline}
        current={nodeId}
        articleClassName="c6-reading-page"
        ready={node !== null}
      >
        <Breadcrumbs
          items={[
            { label: '课程目录', to: '/courses' },
            ...(parent ? [{ label: parent.titleDisplay, to: c6NodePath(index, parent.id) }] : []),
            { label: nav.titleDisplay },
          ]}
        />
        <PageHeading
          kicker={nav.chunkId === 'chA' || nav.chunkId === 'chB' ? '参考资料' : 'C 语言课程'}
          title={nav.titleDisplay}
        />
        {!node &&
          (failed === nodeId ? (
            <StatePanel kind="error" title="本节内容读取失败" description="正文和代码按章节加载。">
              <button
                className="button button-secondary"
                onClick={() => {
                  setFailed('');
                  retry((n) => n + 1);
                }}
              >
                重试本节
              </button>
            </StatePanel>
          ) : (
            <PageLoading variant="article" label="正在读取本节" />
          ))}
        {node && (
          <>
            <C6TeachingReading
              text={
                node.body.startsWith(`# ${nav.titleDisplay}\n`)
                  ? node.body.slice(nav.titleDisplay.length + 3)
                  : node.body
              }
            />
            {guides.length > 0 && (
              <section className="c6-section">
                <h2>来源习题指导 · 选做</h2>
                {guides.map(
                  (guide) =>
                    guide.kind === 'source-design-guide' && (
                      <details key={guide.ref.id}>
                        <summary>{guide.goal}</summary>
                        <C6TeachingReading text={guide.discussion} />
                      </details>
                    ),
                )}
              </section>
            )}
            {lesson && lesson[5].length > 0 && (
              <section className="c6-section c6-section-practice">
                <h2>动手练习</h2>
                {lesson[5].map((id) => (
                  <Link key={id} className="button button-secondary" to={`/practice/${id}`}>
                    {state.projection?.exercises.find((e) => e.id === id)?.passed
                      ? '去练习（已通过）'
                      : '去练习'}
                  </Link>
                ))}
              </section>
            )}
            {lesson && <ReadingEnd key={lesson[0]} lessonId={lesson[0]} knowledgeId={lesson[3]} />}
            {next && (
              <nav className="c6-next-link" aria-label="下一小节">
                <Link className="text-link" to={`/lessons/${next[0]}`}>
                  下一小节：{manifest.nodes.find((n) => `node.${n.id}` === next[1])?.titleDisplay}
                </Link>
              </nav>
            )}
            {lesson && <LearningSaveStatus />}
            <CourseReturn path="/courses" />
          </>
        )}
      </CourseReader>
    </div>
  );
}
