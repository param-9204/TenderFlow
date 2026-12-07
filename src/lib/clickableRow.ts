import type * as React from 'react';

/**
 * Props for a table row that opens something on click. Adds keyboard access:
 * the row is focusable and Enter or Space activates it. Keys pressed on controls
 * inside the row are left alone.
 */
export function clickableRow(onActivate: () => void) {
  return {
    tabIndex: 0,
    className: 'cursor-pointer hover:bg-bg focus-visible:bg-bg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink',
    onClick: onActivate,
    onKeyDown: (e: React.KeyboardEvent<HTMLTableRowElement>) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onActivate();
      }
    },
  };
}
