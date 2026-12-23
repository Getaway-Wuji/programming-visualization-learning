import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useCardExpansion } from './card-expansion';
import { useCompactReading } from './use-compact-reading';
import '../python3/python.css';

interface OutlineEntry {
  id: string;
  parent: string | null;
  title: string;
  path: string;
}

// Scroll only the outline. Scrolling the article could mark an unread lesson as read.
function showCurrentEntry(outline: HTMLDetailsElement | null) {
  if (!outline?.open) return;
  const list = outline.querySelector('.python-tree');
  const active = list?.querySelector('[aria-current="page"]');
  if (!list || !active || list.scrollHeight <= list.clientHeight) return;
  const bounds = list.getBoundingClientRect();
  const row = active.getBoundingClientRect();
  if (row.top < bounds.top || row.bottom > bounds.bottom)
    list.scrollTop += row.top - bounds.top - (bounds.height - row.height) / 2;
}

export function CourseOutline({
  current,
  title,
  children,
}: {
  current: string;
  title: string;
  children: ReactNode;
}) {
  const compact = useCompactReading();
  const outline = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    showCurrentEntry(outline.current);
  }, [current, compact]);
  return (
    <details
      ref={outline}
      className="python-directory"
      open={!compact}
      onToggle={(event) => showCurrentEntry(event.currentTarget)}
    >
      <summary>{title}</summary>
      {children}
    </details>
  );
}

export function CourseReader({
  outline,
  current,
  articleClassName,
  ready = true,
  children,
}: {
  outline: readonly OutlineEntry[];
  current: string;
  articleClassName: string;
  ready?: boolean;
  children: ReactNode;
}) {
  const article = useCardExpansion<HTMLElement>(ready);
  const byParent = new Map<string | null, OutlineEntry[]>();
  for (const entry of outline) {
    const siblings = byParent.get(entry.parent);
    if (siblings) siblings.push(entry);
    else byParent.set(entry.parent, [entry]);
  }

  const rows = (parent: string | null): ReactNode =>
    byParent.get(parent)?.map((entry) => (
      <li key={entry.id}>
        <Link to={entry.path} aria-current={entry.id === current ? 'page' : undefined}>
          {entry.title}
        </Link>
        {byParent.has(entry.id) && <ul>{rows(entry.id)}</ul>}
      </li>
    ));

  return (
    <div className="python-article-grid">
      <CourseOutline current={current} title="本章目录">
        <ul className="python-tree">{rows(null)}</ul>
      </CourseOutline>
      <article ref={article} className={`python-reading ${articleClassName}`}>
        {children}
      </article>
    </div>
  );
}
