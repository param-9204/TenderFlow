import * as React from 'react';
import { cn } from '@/lib/utils';

/** Header cell of an inline-edit grid (bordered spreadsheet-style table). */
export function GridTh({ align = 'right', className, children }: { align?: 'left' | 'right'; className?: string; children?: React.ReactNode }) {
  return (
    <th className={cn('border border-border bg-bg/70 px-3 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap text-muted uppercase', align === 'right' ? 'text-right' : 'text-left', className)}>
      {children}
    </th>
  );
}

/** Body cell of an inline-edit grid. Editable cells have no padding: the edit button or editor fills them. */
export function GridTd({ align = 'right', editable, active, computed, colSpan, className, children }: {
  align?: 'left' | 'right';
  editable?: boolean;
  active?: boolean;
  computed?: boolean;
  colSpan?: number;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <td
      colSpan={colSpan}
      className={cn(
        'border border-border align-middle',
        align === 'right' ? 'text-right' : 'text-left',
        editable ? 'p-0' : 'px-3 py-2.5',
        computed && 'bg-sunken/60 text-muted',
        active && 'outline-2 -outline-offset-2 outline-accent',
        className,
      )}
    >
      {children}
    </td>
  );
}
