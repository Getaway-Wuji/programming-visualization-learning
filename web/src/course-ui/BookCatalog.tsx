import { Link } from 'react-router';
import { languages } from '../learning/languages';
import { CourseCatalog } from './CourseCatalog';

interface BookCatalogProps {
  language: 'cpp' | 'rust' | 'mysql';
  catalog: readonly { id: string; parent: string | null; number?: string; title: string }[];
  exercises: Readonly<Record<string, { lesson: string; title: string }>>;
  completed: ReadonlySet<string>;
}

export function BookCatalog({ language, catalog, exercises, completed }: BookCatalogProps) {
  const { directory, label } = languages.find((item) => item.id === language)!;
  const practice = new Set(Object.values(exercises).map((exercise) => exercise.lesson));
  return (
    <>
      <CourseCatalog
        entries={catalog.map(({ id, parent, number, title }) => ({
          id,
          parent,
          title: number ? number + ' ' + title : title,
          to: directory + '/lesson/' + id,
          runnable: practice.has(id),
          practice: practice.has(id),
          completed: completed.has(id),
        }))}
      />
      <aside className="course-catalog-panel" aria-label={label + ' 课程练习'}>
        <h2>课程练习</h2>
        <ul className="course-exercises">
          {Object.entries(exercises).map(([id, exercise]) => (
            <li key={id}>
              <Link to={directory + '/practice/' + id}>{exercise.title}</Link>
            </li>
          ))}
        </ul>
      </aside>
    </>
  );
}
