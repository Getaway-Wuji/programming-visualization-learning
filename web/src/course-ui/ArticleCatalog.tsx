import type { JavaManifest } from '../java/content-types';
import type { PythonManifest } from '../python3/content-types';
import { CourseCatalog, type CatalogEntry } from './CourseCatalog';
import { useCourseNavigation } from './CourseUi';

interface ArticleCatalogProps {
  language: 'python' | 'java';
  manifest: Pick<
    JavaManifest | PythonManifest,
    'sections' | 'chunks' | 'supplementarySidebarLinks'
  >;
  completed: ReadonlySet<string>;
}

export function ArticleCatalog({ language, manifest, completed }: ArticleCatalogProps) {
  const navigation = useCourseNavigation(language);
  if (!navigation.value && !navigation.failed) return <p role="status">正在读取教材目录…</p>;
  const sections = manifest.sections.map((section) => ({
    id: section.sourceNodeId,
    title: section.titleOriginal ?? '基础教程',
  }));
  // The navigation index already contains the lesson URLs. No article bodies are needed here.
  const lessons = new Map<string, CatalogEntry[]>();
  for (const [id, title, to, mode] of navigation.value?.lessons ?? []) {
    const parent = to.slice(0, to.lastIndexOf('/'));
    const siblings = lessons.get(parent) ?? [];
    siblings.push({
      id,
      title,
      to,
      parent,
      runnable: mode !== 'reading',
      practice: mode === 'practice',
      completed: completed.has(id),
    });
    lessons.set(parent, siblings);
  }
  const entries = sections.flatMap(({ id: parent }) => {
    const articles = manifest.chunks
      .filter((article) => article.parent === parent)
      .map((article) => {
        const to = '/' + language + '/article/' + article.articleSourceOrder;
        const items = lessons.get(to) ?? [];
        return {
          order: article.orderInGroup,
          entry: {
            id: to,
            parent,
            to,
            title: article.titleDisplay,
            runnable: items.some((item) => item.runnable),
            practice: items.some((item) => item.practice),
          },
        };
      });
    const references = manifest.supplementarySidebarLinks
      .filter((link) => link.sourceParent === parent)
      .map((link) => ({
        order: link.groupOrder,
        entry: { id: link.url, parent, title: link.title, to: link.url, external: true },
      }));
    return [...articles, ...references]
      .sort((a, b) => a.order - b.order)
      .flatMap(({ entry }) => [entry, ...(lessons.get(entry.id) ?? [])]);
  });
  return (
    <>
      {navigation.failed && (
        <p role="alert">
          暂时无法展开小节，仍可打开文章。<button onClick={navigation.retry}>重试</button>
        </p>
      )}
      <CourseCatalog sections={sections} entries={entries} />
    </>
  );
}
