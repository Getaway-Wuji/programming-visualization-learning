import type { ComponentProps } from 'react';
import { Link } from 'react-router';
import { CatalogFilters, useCatalogFilters } from '../components/CatalogFilters';
import { Icon } from '../components/Icon';
import { paths } from '../navigation';
import { visualCategories, visualModules } from './catalog';
import './lab.css';

const categoryIcons = new Map<string, ComponentProps<typeof Icon>['name']>([
  ['排序算法', 'chart'],
  ['查找算法', 'search'],
  ['数据结构', 'layers'],
  ['树与图', 'tree'],
  ['动态规划', 'blocks'],
  ['经典算法', 'target'],
]);

export function VisualLabCatalog() {
  const model = useCatalogFilters(['q', 'category']);
  const category =
    visualCategories.find((name) => name === model.filters.get('category')) ?? '全部';
  const keyword = model.query.trim().toLowerCase();
  const visible = visualModules.filter(
    (s) =>
      (category === '全部' || s.category === category) &&
      `${s.title} ${s.description} ${s.category}`.toLowerCase().includes(keyword),
  );

  return (
    <section className="course-frame catalog-browser lab-catalog" aria-label="算法可视化目录">
      <header className="catalog-heading">
        <h1 tabIndex={-1}>算法与演示</h1>
        <span className="muted">C++ 可视化</span>
      </header>
      <CatalogFilters
        model={model}
        groupLabel="算法分类"
        searchLabel="查找算法"
        placeholder="搜索算法，如红黑树、背包"
        result={visible.length ? `共 ${visible.length} 个算法模块` : '没有找到匹配的算法。'}
      >
        {['全部', ...visualCategories].map((name) => (
          <button
            type="button"
            key={name}
            aria-pressed={category === name}
            onClick={() => model.choose('category', name === '全部' ? '' : name)}
          >
            {name}
          </button>
        ))}
      </CatalogFilters>
      <div className="lab-category-grid">
        {visualCategories.map((name) => {
          const items = visible.filter((item) => item.category === name);
          if (!items.length) return null;
          return (
            <section className="card lab-category" key={name}>
              <h2>
                <Icon name={categoryIcons.get(name) ?? 'code'} />
                {name}
                <span className="muted">{items.length} 个</span>
              </h2>
              <ul>
                {items.map((spec) => (
                  <li key={spec.slug}>
                    <Link to={paths.algorithmLab(spec.slug)}>
                      <strong>{spec.title}</strong>
                      <span className="muted">{spec.description}</span>
                      <span className="lab-complexity">{spec.complexity}</span>
                      <Icon name="chevron" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </section>
  );
}
