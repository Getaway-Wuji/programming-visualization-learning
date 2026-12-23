import { useSyncExternalStore } from 'react';

const compact = typeof matchMedia === 'function' ? matchMedia('(max-width: 760px)') : undefined;

function subscribe(update: () => void) {
  compact?.addEventListener('change', update);
  return () => compact?.removeEventListener('change', update);
}

const isCompact = () => compact?.matches ?? false;

export function useCompactReading() {
  return useSyncExternalStore(subscribe, isCompact, () => false);
}
