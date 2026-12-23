import { Link } from 'react-router';
import { Icon } from '../components/Icon';
import { useLearning } from '../learning/react';
import { KnowledgeMarkButton, KnowledgeMarksStatus } from '../review-notebook/marks';
import { useMemo } from 'react';

export function C6KnowledgeOverview() {
  const { state } = useLearning();
  const index = state.c6!.index!,
    manifest = state.c6!.manifest!;
  const completed = useMemo(
    () => new Set(state.projection?.lessons.filter((l) => l.completed).map((l) => l.id)),
    [state.projection],
  );
  const chapters = useMemo(() => {
    const titles = new Map(manifest.nodes.map((node) => [`node.${node.id}`, node.titleDisplay]));
    const byChapter = new Map<string, (typeof index.lessons)[number][]>();
    for (const lesson of index.lessons) {
      const group = byChapter.get(lesson[2]) ?? [];
      group.push(lesson);
      byChapter.set(lesson[2], group);
    }
    return index.knowledge
      .filter((k) => k[2] === 'chapter')
      .map((chapter) => ({
        id: chapter[0],
        title: titles.get(chapter[1])!,
        lessons: (byChapter.get(chapter[1]) ?? []).map((lesson) => ({
          lesson,
          title: titles.get(lesson[1])!,
        })),
      }));
  }, [index, manifest]);
  const progress = useMemo(
    () =>
      chapters.map((chapter) => ({
        ...chapter,
        read: chapter.lessons.filter(({ lesson }) => completed.has(lesson[0])).length,
      })),
    [chapters, completed],
  );
  const chapterLit = progress.filter(({ read, lessons }) => read === lessons.length).length;
  return (
    <section
      className="card c6-section home-knowledge"
      aria-labelledby="c6-knowledge-title"
      data-testid="c6-knowledge-map"
    >
      <header>
        <h2 id="c6-knowledge-title">
          我的知识图谱{' '}
          <span>
            ·{' '}
            {state.projection
              ? `${completed.size + chapterLit} / ${index.lessons.length + chapters.length} 已点亮`
              : '学习记录待确认'}
          </span>
        </h2>
        <Link className="text-link" to="/notebook">
          查看动手课依据和复习建议 →
        </Link>
      </header>
      <p className="muted">点亮表示阅读进度。展开章节，查看每一节的记录。</p>
      <KnowledgeMarksStatus />
      {progress.map(({ id, title, read, lessons }) => (
        <details key={id}>
          <summary>
            <Icon name="chevron" />
            <span>{title}</span>
            {state.projection && <progress value={read} max={lessons.length} aria-hidden="true" />}
            <span className="muted">
              {state.projection ? read : '—'} / {lessons.length}
            </span>
          </summary>
          <ul className="c6-knowledge-list">
            {lessons.map(({ lesson, title }) => (
              <li key={lesson[0]}>
                <div>
                  <Link to={`/lessons/${lesson[0]}`}>{title}</Link>
                  <small>
                    {state.projection
                      ? completed.has(lesson[0])
                        ? '已点亮'
                        : '未学完'
                      : '记录待确认'}
                  </small>
                </div>
                <KnowledgeMarkButton lessonId={lesson[0]} knowledgeId={lesson[3]} />
              </li>
            ))}
          </ul>
        </details>
      ))}
    </section>
  );
}
