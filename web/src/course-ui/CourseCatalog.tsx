import { useMemo, useRef, useState, type ReactNode } from 'react';
import { CourseCatalogHeader, CourseMode, CourseOpenLink } from './CourseUi';

export interface CatalogEntry {
  id: string;
  parent: string | null;
  title: string;
  to: string;
  external?: boolean;
  reference?: boolean;
  runnable?: boolean;
  practice?: boolean;
  completed?: boolean;
  progress?: string;
}

interface CatalogProps {
  entries: readonly CatalogEntry[];
  sections?: readonly { id: string; title: string }[];
  rootClassName?: string;
  emptyMessage?: string;
  afterTree?: ReactNode;
}

const searchKey = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/gu, '');

function CatalogLink({ entry, branch }: { entry: CatalogEntry; branch: boolean }) {
  if (entry.external) {
    return (
      <a href={entry.to} rel="noreferrer">
        {entry.title}（来源参考）
      </a>
    );
  }
  return (
    <>
      <CourseOpenLink to={entry.to}>
        {entry.title}
        {entry.progress && (
          <span className="course-mode">
            <span className={entry.completed ? 'course-read' : undefined}>{entry.progress}</span>
          </span>
        )}
      </CourseOpenLink>
      {entry.reference ? (
        <span className="course-mode">
          <span>参考资料</span>
        </span>
      ) : (
        ((!branch && !entry.progress) || entry.runnable) && (
          <CourseMode
            runnable={entry.runnable}
            practice={entry.practice}
            contains={branch}
            completed={!entry.progress && entry.completed}
          />
        )
      )}
    </>
  );
}

/** Keep textbook order, including introductions that have their own reading URL. */
export function CourseCatalog({
  entries,
  sections,
  rootClassName,
  emptyMessage = '没有匹配的小节。',
  afterTree,
}: CatalogProps) {
  const [query, setQuery] = useState('');
  const term = searchKey(query);
  const panel = useRef<HTMLElement>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>();
  const { children, titles } = useMemo(() => {
    const children = new Map<string | null, CatalogEntry[]>();
    const titles = new Map<string, string>();
    for (const entry of entries) {
      const siblings = children.get(entry.parent) ?? [];
      siblings.push(entry);
      children.set(entry.parent, siblings);
      titles.set(entry.id, searchKey(entry.title));
    }
    return { children, titles };
  }, [entries]);
  const first = entries.find((entry) => !entry.reference && children.has(entry.id));
  const matches = term ? entries.filter((entry) => titles.get(entry.id)?.includes(term)) : [];
  const rootClass = rootClassName ? 'course-tree ' + rootClassName : 'course-tree';

  function search(value: string) {
    // Native details handle toggles without re-rendering hundreds of lessons.
    if (!term && searchKey(value) && panel.current) {
      const open = panel.current.querySelectorAll<HTMLDetailsElement>('details[open]');
      setExpanded(new Set(Array.from(open, (item) => item.dataset.entry!)));
    }
    setQuery(value);
  }

  function rows(items: readonly CatalogEntry[], root = false): ReactNode {
    return (
      <ul className={root ? rootClass : 'course-tree'}>
        {items.map((entry) => {
          const nested = children.get(entry.id);
          if (term || !nested) {
            return (
              <li key={entry.id} data-card-expansion-source={!entry.external || undefined}>
                <CatalogLink entry={entry} branch={!!nested} />
              </li>
            );
          }
          return (
            <li key={entry.id}>
              <details
                data-entry={entry.id}
                open={expanded ? expanded.has(entry.id) : first === entry}
              >
                <summary>
                  {entry.title}
                  {entry.runnable && <CourseMode runnable practice={entry.practice} contains />}
                </summary>
                <CourseOpenLink
                  className="course-guide"
                  to={entry.to}
                  aria-label={'阅读导读 · ' + entry.title}
                >
                  阅读导读
                </CourseOpenLink>
                {rows(nested)}
              </details>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <>
      <section ref={panel} className="course-catalog-panel" aria-label="教材目录">
        <CourseCatalogHeader query={query} change={search} />
        {term ? (
          <section aria-label="章节搜索结果">
            {matches.length ? (
              <>
                <p className="muted" role="status">
                  找到 {matches.length} 个目录项
                </p>
                {rows(matches, true)}
              </>
            ) : (
              <p role="status">{emptyMessage}</p>
            )}
          </section>
        ) : sections ? (
          sections.map(({ id, title }) => (
            <section key={id} aria-label={title}>
              <h2>{title}</h2>
              {rows(children.get(id) ?? [], true)}
            </section>
          ))
        ) : (
          rows(children.get(null) ?? [], true)
        )}
      </section>
      {!term && afterTree}
    </>
  );
}
