import { practiceName, practiceMatches, sqlOrder } from '../learning/practice-names';
import { Link } from 'react-router';
import { CatalogFilters, useCatalogFilters } from '../components/CatalogFilters';
import { Icon } from '../components/Icon';
import { StatePanel } from '../components/Ui';
import practiceCatalog from '../generated/learning-navigation/exercises';
import { languages } from '../learning/languages';
import { useLearning } from '../learning/react';
import '../course-ui/course-ui.css';
import './practice-catalog.css';

export function C6PracticeCatalog() {
  const { state, service } = useLearning();
  const model = useCatalogFilters(['language', 'q', 'status', 'order']);
  const { filters, query, choose } = model;
  const selected = languages.find(({ id }) => id === filters.get('language'))?.id ?? 'all';
  const keyword = query.trim().toLocaleLowerCase();
  const passed = new Set(
    state.snapshot?.progress
      .filter((row) => row.eventType === 'exercise.passed')
      .map((row) => row.subjectRef.id),
  );
  const cPassed = new Set(
    state.projection?.exercises.filter((row) => row.passed).map((row) => row.id),
  );
  const queryFirst = selected === 'mysql' && filters.get('order') === 'query';
  const requestedStatus = filters.get('status');
  const hasProgress = !!state.snapshot && !!state.projection;
  const status =
    hasProgress && (requestedStatus === 'passed' || requestedStatus === 'remaining')
      ? requestedStatus
      : '';
  const entries = languages
    .filter(({ id }) => selected === 'all' || id === selected)
    .flatMap(({ id: language, label }) => {
      const exercises = practiceCatalog[language];
      const items = exercises.map(([id, title, path], index) => ({
        id,
        title,
        path,
        label,
        number: index + 1,
        passed: (language === 'c' ? cPassed : passed).has(id),
      }));
      if (language === 'mysql' && queryFirst)
        items.sort((a, b) => sqlOrder.indexOf(a.id) - sqlOrder.indexOf(b.id));
      return items;
    })
    .filter((item) => !status || item.passed === (status === 'passed'))
    .filter(
      ({ id, label, title, number }) =>
        !keyword || practiceMatches(id, label, title, number, keyword),
    );

  return (
    <div className="course-frame catalog-browser practice-browser">
      <header className="catalog-heading">
        <h1 tabIndex={-1}>练习</h1>
        <Link className="button button-secondary" to="/bugs">
          Bug 修复闯关 <Icon name="arrow" />
        </Link>
      </header>
      <CatalogFilters
        model={model}
        groupLabel="按语言筛选练习"
        searchLabel="查找练习"
        placeholder="语言或题目关键词"
        result={entries.length ? `共 ${entries.length} 道练习` : '没有找到匹配的练习。'}
        options={
          <>
            <select
              aria-label="练习进度"
              value={status}
              disabled={!hasProgress}
              onChange={(event) => choose('status', event.target.value)}
            >
              <option value="">全部进度</option>
              <option value="remaining">尚未通过</option>
              <option value="passed">已通过</option>
            </select>
            {selected === 'mysql' && (
              <select
                aria-label="练习顺序"
                value={queryFirst ? 'query' : 'book'}
                onChange={(e) => choose('order', e.target.value === 'query' ? 'query' : '')}
              >
                <option value="book">按教材顺序</option>
                <option value="query">先查询，再写入和事务</option>
              </select>
            )}
          </>
        }
      >
        <button
          type="button"
          aria-label="全部语言"
          aria-pressed={selected === 'all'}
          onClick={() => choose('language', '')}
        >
          全部<span>语言</span>
        </button>
        {languages.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={selected === id}
            onClick={() => choose('language', id)}
          >
            {label}
          </button>
        ))}
      </CatalogFilters>
      {state.c6?.status === 'failed' && (
        <StatePanel
          kind="error"
          title="课程资源暂时无法读取"
          description="练习目录仍可浏览。重新读取后可显示已保存的进度。"
        >
          <button
            type="button"
            className="button button-secondary"
            onClick={() => void service.start()}
          >
            重新读取
          </button>
        </StatePanel>
      )}
      <div className="c6-practice-catalog">
        {entries.map((entry) => (
          <Link className="c6-practice-entry" key={entry.id} to={entry.path}>
            <span className="muted">
              {entry.label} · 练习 {entry.number}
              {entry.title === '实例' ? ' · 实例' : ''}
            </span>
            <h2>{practiceName(entry.id, entry.title)}</h2>
            <span className={entry.passed ? 'practice-passed' : undefined}>
              {entry.passed ? '已通过 · 再练一次' : state.snapshot ? '开始练习' : '打开练习'} →
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
