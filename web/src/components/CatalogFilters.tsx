import { useRef, useState, type ReactNode } from 'react';
import { useNavigationType, useSearchParams } from 'react-router';
import { Icon } from './Icon';
import './catalog-filters.css';

export function useCatalogFilters(keys: readonly string[]) {
  const [params, setParams] = useSearchParams();
  const navigation = useNavigationType();
  // Local values keep rapid keyboard and IME edits together while the URL is replaced.
  const [filters, setFilters] = useState(params);
  const [origin, setOrigin] = useState(params);
  if (navigation !== 'REPLACE' && params !== origin) {
    setOrigin(params);
    setFilters(params);
  }
  const update = (next: URLSearchParams) => {
    setFilters(next);
    setParams(next, { replace: true, preventScrollReset: true });
  };
  const choose = (key: string, value: string) => {
    const next = new URLSearchParams(filters);
    if (value) next.set(key, value);
    else next.delete(key);
    update(next);
  };
  const reset = () => {
    const next = new URLSearchParams(filters);
    for (const key of keys) next.delete(key);
    update(next);
  };
  return {
    filters,
    query: filters.get('q') ?? '',
    choose,
    reset,
    active: keys.some((key) => filters.has(key)),
  };
}

export function CatalogFilters({
  model,
  groupLabel,
  searchLabel,
  placeholder,
  result,
  options,
  children,
}: {
  model: ReturnType<typeof useCatalogFilters>;
  groupLabel: string;
  searchLabel: string;
  placeholder: string;
  result: string;
  options?: ReactNode;
  children: ReactNode;
}) {
  const searchbox = useRef<HTMLInputElement>(null);
  return (
    <>
      <div className="catalog-filters">
        <div className="catalog-choices" role="group" aria-label={groupLabel}>
          {children}
        </div>
        <div className="catalog-search-row">
          <label className="catalog-keyword">
            <Icon name="search" />
            <input
              ref={searchbox}
              type="search"
              aria-label={searchLabel}
              value={model.query}
              onChange={(event) => model.choose('q', event.target.value)}
              placeholder={placeholder}
            />
          </label>
          {options}
        </div>
      </div>
      <div className="catalog-count">
        <span className="muted" role="status">
          {result}
        </span>
        {model.active && (
          <button
            type="button"
            className="text-link"
            onClick={() => {
              model.reset();
              searchbox.current?.focus({ preventScroll: true });
            }}
          >
            重置筛选
          </button>
        )}
      </div>
    </>
  );
}
