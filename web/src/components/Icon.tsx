const shapes = {
  menu: 'M4 6h16M4 12h16M4 18h16',
  sidebar: 'M9 4v16M4 4h16v16H4V4m11 5-3 3 3 3',
  expand: 'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5',
  restore: 'M8 3v5H3m18 0h-5V3M3 16h5v5m8 0v-5h5',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon: 'M20.5 14.1A8.8 8.8 0 0 1 9.9 3.5 8.8 8.8 0 1 0 20.5 14.1Z',
  home: 'M3 10 12 3l9 7v10h-6v-6H9v6H3Z',
  book: 'M12 5c-3-2-6-2-9-1v15c3-1 6-1 9 1m0-15c3-2 6-2 9-1v15c-3-1-6-1-9 1V5',
  terminal:
    'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm2 5 3 3-3 3m6 0h4',
  braces:
    'M9 3H8a2 2 0 0 0-2 2v4c0 2-2 3-3 3 1 0 3 1 3 3v4a2 2 0 0 0 2 2h1M15 3h1a2 2 0 0 1 2 2v4c0 2 2 3 3 3-1 0-3 1-3 3v4a2 2 0 0 1-2 2h-1',
  cup: 'M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5Zm13 0h1a3 3 0 0 1 0 6h-1M7 5V3m4 2V3m4 2V3M3 21h16',
  layers: 'm12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5',
  package: 'm12 2 9 5v10l-9 5-9-5V7Zm0 20V12L3 7m9 5 9-5M8 5l8 5',
  database: 'M4 6a8 3 0 1 0 16 0A8 3 0 1 0 4 6Zm0 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0',
  hash: 'M10 3 6 21M18 3l-4 18M4 9h17M3 15h17',
  forward: 'm13 6 6 6-6 6M6 6l6 6-6 6',
  bookmark: 'M6 3h12v18l-6-4-6 4ZM9 8h6',
  pen: 'm16 4 4 4M4 16 17 3a1.5 1.5 0 0 1 2 0l2 2a1.5 1.5 0 0 1 0 2L8 20l-5 1Zm10 5h7',
  cap: 'm12 4 10 5-10 5L2 9Zm-6 7v6q6 5 12 0v-6m4-2v7',
  notebook: 'M6 3h13v18H6zM3 7h5m-5 5h5m-5 5h5m4-10h4m-4 4h4',
  award: 'M6 9a6 6 0 1 0 12 0A6 6 0 1 0 6 9Zm2 5-1 8 5-3 5 3-1-8',
  search: 'M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0Zm12 5 6 6',
  target: 'M21 12a9 9 0 1 1-9-9m4 9a4 4 0 1 1-4-4m0 4 6-6m-1 1V4l3-2v3h3l-2 2Z',
  play: 'm9 5 11 7-11 7V5',
  settings:
    'M4 7h3m5 0h8M4 17h8m5 0h3M12 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  chevron: 'm9 5 7 7-7 7',
  blocks: 'M3 5h7v7H3V5m11 0h7v7h-7V5M8 16h8v5H8v-5',
  code: 'm7 6-6 6 6 6m10-12 6 6-6 6M14 3l-4 18',
  chart: 'M4 3v17h17M8 15v-4m5 4V6m5 9v-6',
  tree: 'M9 3h6v5H9zM3 16h6v5H3zm12 0h6v5h-6zM12 8v4m-6 4v-4h12v4',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18m0 4v5l4 2',
  alert: 'M12 3 2 21h20L12 3m0 6v5m0 3v1',
  check: 'm5 12 4 4L19 6',
  wrap: 'M3 6h17M3 11h14a3.5 3.5 0 1 1 0 7h-5m3-3-3 3 3 3M3 16h5',
  copy: 'M9 9h11v12H9zM15 5V3H4v12h2',
  close: 'm6 6 12 12M6 18 18 6',
  refresh: 'M20 8a9 9 0 1 0 0 8m0-13v5h-5',
  leaf: 'M19 3C6 3 3 8 5 15c2 6 12 4 14-12M5 20 15 9',
} as const;

export function Icon({ name, className = '' }: { name: keyof typeof shapes; className?: string }) {
  return (
    <svg
      className={className}
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={shapes[name]} />
    </svg>
  );
}
