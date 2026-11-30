import type { ComponentPropsWithoutRef } from 'react';

export function WatchlistAddButton(props: ComponentPropsWithoutRef<'button'>) {
  return <button {...props} type="button" className="market-compact-button market-plus">
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2 6h8M6 2v8" />
    </svg>
  </button>;
}
