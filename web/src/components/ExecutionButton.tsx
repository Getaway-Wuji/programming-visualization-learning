import type { ComponentPropsWithoutRef } from 'react';

// Keep keyboard focus in place while the worker runs. Native disabled is still
// used for unavailable actions (invalid input, read-only archive, etc.).
export function ExecutionButton({
  busy,
  onClick,
  ...props
}: ComponentPropsWithoutRef<'button'> & { busy: boolean }) {
  return (
    <button
      type="button"
      {...props}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      onClick={busy ? undefined : onClick}
    />
  );
}
