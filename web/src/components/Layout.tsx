import { languages } from '../learning/languages';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import type { ReactNode } from 'react';
import { Icon } from './Icon';
import brandMark from './step-mark.svg';
import { useLearning } from '../learning/react';
import { useAppearance } from '../appearance/react';
import { ThemeModeToggle } from '../appearance/ThemeModeToggle';
import { useWorkbench } from '../workbench/react';
import { useAchievements } from '../achievements/react';
import { useReviews } from '../review-scheduler/react';
import { HomePanel } from '../learning/HomePanel';
import { useSidebarSelection } from './useSidebarSelection';
import './sidebar-selection.css';

const courseNavigation = {
  c: { icon: 'terminal', title: 'C 语言 · 从零开始' },
  python: { icon: 'braces', title: 'Python 3 · 课程与工作台' },
  java: { icon: 'cup', title: 'Java · 课程与工作台' },
  cpp: { icon: 'layers', title: 'C++ · 课程与工作台' },
  rust: { icon: 'package', title: 'Rust · 课程与工作台' },
  mysql: { icon: 'database', title: 'MySQL · SQL 与数据库' },
  csharp: { icon: 'hash', title: 'C# · 控制台与数组' },
  go: { icon: 'forward', title: 'Go · 数组与切片' },
  kotlin: { icon: 'bookmark', title: 'Kotlin · 空值与列表' },
} as const;

const navigationGroups = [
  { label: '总览', items: [{ to: '/', label: '学习首页', icon: 'home' }] },
  {
    label: '课程学习',
    items: languages.map(({ id, label, directory }) => ({
      to: directory,
      label: id === 'c' ? 'C 语言课程' : label + ' 课程',
      icon: courseNavigation[id].icon,
    })),
  },
  {
    label: '实践工具',
    items: [
      { to: '/practice', label: '练习', icon: 'pen' },
      { to: '/advanced', label: '进阶课程', icon: 'cap' },
      { to: '/cases', label: '算法与演示', icon: 'chart' },
      { to: '/custom-code', label: 'C 代码工作台', icon: 'code' },
    ],
  },
  {
    label: '我的学习',
    items: [
      { to: '/notebook', label: '错题与陌生点', icon: 'refresh' },
      { to: '/study-notes', label: '学习笔记', icon: 'notebook' },
      { to: '/achievements', label: '学习成就', icon: 'award' },
      { to: '/settings', label: '设置', icon: 'settings' },
    ],
  },
] as const;
const navigation = navigationGroups.map(({ items }) => items).flat();

function pageTitle(path: string, compact: boolean) {
  if (path === '/') return compact ? '一步一懂' : '学习首页';
  if (path.startsWith('/bugs/memory/')) return '受限 C++ · Bug 闯关';
  if (path.startsWith('/bugs')) return '练习';
  if (/^\/(algorithms|nodes|structures|classics)\//.test(path)) return '算法演示 · C++';
  if (path.startsWith('/advanced')) return '进阶课程 · C / C++';
  if (path === '/memory' || path === '/compare') return '程序执行观察';
  const section = '/' + path.split('/')[1];
  const language = languages.find((item) => item.directory === section);
  if (language) return courseNavigation[language.id].title;
  return navigation.find((item) => item.to === section)?.label ?? courseNavigation.c.title;
}

export function Layout({ children }: { children: ReactNode }) {
  const location = useLocation();
  const { state: learning } = useLearning();
  const appearance = useAppearance();
  const workbench = useWorkbench();
  const achievementState = useAchievements().state;
  const reviewState = useReviews().state;
  const [pointsOpen, setPointsOpen] = useState(false);
  const points =
    learning.snapshot && !learning.recovery?.ledgerUncertain
      ? learning.snapshot.ledger
          .reduce((sum, row) => sum + (row.status === 'posted' ? BigInt(row.points) : 0n), 0n)
          .toString()
      : null;
  const [menu, setMenu] = useState({ path: '', open: false });
  const [tools, setTools] = useState({ path: '', open: false });
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 1100px)').matches);
  const menuOpen = narrow && menu.path === location.pathname && menu.open;
  const navToggle = useRef<HTMLButtonElement>(null);
  const closeMenu = (restoreFocus = true) => {
    setMenu({ path: location.pathname, open: false });
    if (restoreFocus) requestAnimationFrame(() => navToggle.current?.focus());
  };
  useEffect(() => {
    const media = matchMedia('(max-width: 1100px)');
    const changed = () => {
      setNarrow(media.matches);
      if (!media.matches) setMenu((current) => ({ ...current, open: false }));
    };
    media.addEventListener('change', changed);
    return () => media.removeEventListener('change', changed);
  }, []);
  useEffect(() => {
    if (menuOpen) document.querySelector<HTMLButtonElement>('.sidebar-close')?.focus();
  }, [menuOpen]);
  const previousPath = useRef(location.pathname);
  useEffect(() => {
    // Keep native initial-page tab order. Focus the new heading only after
    // navigation within this document, including browser back/forward.
    if (previousPath.current === location.pathname) return;
    previousPath.current = location.pathname;
    const main = document.getElementById('main-content');
    const retainedReview =
      location.pathname.endsWith('/review') &&
      main?.querySelector(
        '[data-mode="exercise-review"] [data-testid="trace-view"][data-cursor]:not([data-cursor=""])',
      );
    // The accepted trace positions its first review frame during layout.
    // Do not overwrite that position with the ordinary route-to-top reset.
    if (!retainedReview) window.scrollTo({ top: 0, behavior: 'instant' });
    const focusHeading = () => {
      const heading = main?.querySelector<HTMLElement>('h1');
      if (!heading) return false;
      if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      return document.activeElement === heading;
    };
    if (focusHeading()) return;
    main?.focus({ preventScroll: true });
    const observer = new MutationObserver(() => {
      const active = document.activeElement;
      if ((active && active !== main && active !== document.body) || focusHeading())
        observer.disconnect();
    });
    if (main) observer.observe(main, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [location.pathname]);
  const courseRoute = /^\/(lessons|c6)\//.test(location.pathname);
  const algorithmLabRoute = location.pathname.startsWith('/algorithms/lab/');
  const caseRoute =
    location.pathname.startsWith('/visualize/') ||
    location.pathname.startsWith('/algorithms/') ||
    location.pathname.startsWith('/structures/') ||
    location.pathname.startsWith('/nodes/') ||
    location.pathname.startsWith('/classics/') ||
    location.pathname === '/memory' ||
    location.pathname === '/compare';
  const toolRoute =
    location.pathname === '/custom-code' ||
    caseRoute ||
    location.pathname.startsWith('/practice/') ||
    location.pathname.startsWith('/c6/program/') ||
    /^\/(python|java|cpp|rust|mysql|csharp|go|kotlin)\/(workbench|example|practice)(\/|$)/.test(
      location.pathname,
    ) ||
    location.pathname.startsWith('/advanced/examples/') ||
    location.pathname.startsWith('/advanced/algorithms/');
  const focused = toolRoute && workbench.layout.workbenchMode === 'focus';
  const collapsed = focused || workbench.layout.sidebar === 'collapsed';
  const [title, detail] = pageTitle(location.pathname, narrow || collapsed).split(' · ');
  const selectedPath =
    navigation.find(
      ({ to }) =>
        location.pathname === to || (to !== '/' && location.pathname.startsWith(`${to}/`)),
    )?.to ??
    (courseRoute
      ? '/courses'
      : algorithmLabRoute
        ? '/cases'
        : caseRoute
          ? '/advanced'
          : undefined) ??
    (location.pathname === '/bugs' || location.pathname.startsWith('/bugs/')
      ? '/practice'
      : undefined);
  const { navigationRef, pillRef } = useSidebarSelection(selectedPath, narrow, collapsed);
  return (
    <div
      className="app-shell p05-app"
      data-nav-open={menuOpen}
      data-sidebar={collapsed ? 'collapsed' : 'expanded'}
      data-workbench-mode={focused ? 'focus' : 'standard'}
      data-learning-storage-status={learning.status}
      data-review-storage-status={reviewState.status}
      data-achievement-storage-status={achievementState.status}
      data-learning-reading-status={learning.readingStatus ?? 'unavailable'}
      data-learning-practice-status={learning.practiceStatus ?? 'unavailable'}
      data-learning-reward-status={learning.rewardStatus ?? 'unavailable'}
      data-learning-goal-status={learning.goalStatus ?? 'unavailable'}
      data-learning-profile-status={learning.profileStatus ?? 'unavailable'}
      onKeyDown={(event) => {
        if (menuOpen && event.key === 'Escape') {
          event.preventDefault();
          closeMenu();
        }
      }}
    >
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
      >
        跳到主要内容
      </a>
      {menuOpen && (
        <button
          type="button"
          className="nav-backdrop"
          aria-label="关闭导航遮罩"
          tabIndex={-1}
          onClick={() => closeMenu()}
        />
      )}
      <aside className="sidebar">
        <button
          type="button"
          className="button sidebar-collapse"
          disabled={workbench.disabled}
          aria-label={collapsed ? '展开侧栏' : '收起侧栏'}
          title={collapsed ? '展开侧栏' : '收起侧栏'}
          aria-controls="primary-navigation"
          aria-expanded={!collapsed}
          onClick={() =>
            void workbench.change(
              focused
                ? { sidebar: 'expanded', workbenchMode: 'standard' }
                : { sidebar: collapsed ? 'expanded' : 'collapsed' },
            )
          }
        >
          <Icon name="sidebar" />
          <span>{collapsed ? '展开' : '收起侧栏'}</span>
        </button>
        <button
          type="button"
          className="button button-secondary sidebar-close"
          aria-label="收起导航"
          onClick={() => closeMenu()}
        >
          收起导航
        </button>
        <Link className="brand" to="/" aria-label="编程可视化教学平台 · 学习首页">
          <img className="brand-mark" width="36" height="36" src={brandMark} alt="" />
          <span className="brand-text">
            一步一懂<small>编程可视化教学平台</small>
          </span>
        </Link>
        <nav id="primary-navigation" aria-label="主导航" ref={navigationRef}>
          <span aria-hidden="true" className="sidebar-selection-pill" ref={pillRef} />
          {navigationGroups.map((group) => (
            <div className="nav-group" key={group.label}>
              <p className="nav-group-label">{group.label}</p>
              {group.items.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-label={item.label}
                  title={item.label}
                  onClick={() => {
                    if (menuOpen) closeMenu(item.to === location.pathname);
                  }}
                  className={`nav-link${selectedPath === item.to ? ' active' : ''}`}
                  aria-current={selectedPath === item.to ? 'page' : undefined}
                >
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                </Link>
              ))}
            </div>
          ))}
        </nav>
      </aside>
      <div className="app-content" inert={menuOpen ? true : undefined}>
        <header className="topbar">
          <button
            ref={navToggle}
            className="button nav-toggle"
            type="button"
            aria-label="展开或收起导航"
            aria-controls="primary-navigation"
            aria-expanded={menuOpen}
            onClick={() => setMenu({ path: location.pathname, open: !menuOpen })}
          >
            <Icon name="menu" />
          </button>
          <span className="topbar-title">
            {title}
            {detail && <span className="topbar-detail"> · {detail}</span>}
          </span>
          <div className="local-note">
            {toolRoute && (
              <button
                type="button"
                className="button workbench-focus-toggle"
                disabled={workbench.disabled}
                aria-pressed={focused}
                aria-label={focused ? '退出专注模式' : '进入专注模式'}
                title={focused ? '退出专注模式' : '进入专注模式'}
                onClick={() =>
                  void workbench.change({ workbenchMode: focused ? 'standard' : 'focus' })
                }
              >
                <Icon name={focused ? 'restore' : 'expand'} />
                <span>{focused ? '退出专注' : '专注'}</span>
              </button>
            )}
            <ThemeModeToggle />
            <details
              className="topbar-more"
              open={!narrow || (tools.path === location.pathname && tools.open)}
              onToggle={(event) => {
                if (narrow) setTools({ path: location.pathname, open: event.currentTarget.open });
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector('summary')?.focus();
                }
              }}
            >
              <summary>更多</summary>
              <div className="topbar-tools">
                <span className="preview-badge">本地学习</span>
                <Link to="/settings?panel=data">
                  <Icon name="database" />
                  <span>本地数据</span>
                </Link>
                <button
                  type="button"
                  className="button points-toggle"
                  onClick={() => {
                    setPointsOpen(true);
                    setTools({ path: location.pathname, open: false });
                  }}
                  aria-haspopup="dialog"
                  aria-label={
                    points === null ? '积分暂不可确认，查看明细' : `积分 ${points}，查看明细`
                  }
                >
                  <Icon name="award" /> 积分 {points ?? '—'}
                </button>
              </div>
            </details>
          </div>
        </header>
        {workbench.failed && (
          <div className="notice layout-save-notice" role="alert" data-testid="layout-save-status">
            <span>当前布局仅临时生效，尚未保存。</span>
            <button
              type="button"
              className="text-link"
              disabled={workbench.saving}
              onClick={() => void workbench.retry()}
            >
              重试保存布局
            </button>
            <button
              type="button"
              className="text-link"
              disabled={workbench.saving}
              onClick={workbench.discard}
            >
              采用已保存布局
            </button>
          </div>
        )}
        {appearance.draft && (
          <div className="appearance-preview-note" role="status">
            <span>外观预览尚未保存</span>
            <Link to="/settings?panel=appearance">前往设置保存</Link>
            <button type="button" className="text-link" onClick={appearance.discard}>
              采用已保存外观
            </button>
          </div>
        )}
        <main id="main-content" tabIndex={-1} className="main-content">
          {children}
        </main>
        {pointsOpen && <HomePanel panel="points" dismiss={() => setPointsOpen(false)} />}
      </div>
    </div>
  );
}
