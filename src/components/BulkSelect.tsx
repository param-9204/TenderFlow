import * as React from 'react';
import { Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/form-controls';

/**
 * Row selection for bulk actions. `available` is every id that may be selected right now;
 * anything selected that is no longer available (deleted, filtered by permission, locked) is ignored.
 */
export function useRowSelection(available: readonly string[]) {
  const [picked, setPicked] = React.useState<ReadonlySet<string>>(() => new Set());
  const availableSet = React.useMemo(() => new Set(available), [available]);
  const selected = React.useMemo(() => [...picked].filter((id) => availableSet.has(id)), [picked, availableSet]);

  const toggle = React.useCallback((id: string, on: boolean) => {
    setPicked((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  /** Select or clear a group of rows (for example the rows on the current page). */
  const toggleMany = React.useCallback((ids: readonly string[], on: boolean) => {
    setPicked((s) => {
      const next = new Set(s);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });
  }, []);

  const clear = React.useCallback(() => setPicked(new Set()), []);
  const isSelected = React.useCallback((id: string) => picked.has(id) && availableSet.has(id), [picked, availableSet]);

  return { selected, count: selected.length, isSelected, toggle, toggleMany, clear };
}

export type RowSelection = ReturnType<typeof useRowSelection>;

/** Header checkbox that selects or clears the given rows. Shows a dash when only some are selected. */
export function SelectAllCheckbox({ selection, ids, label }: { selection: RowSelection; ids: readonly string[]; label: string }) {
  const chosen = ids.filter((id) => selection.isSelected(id)).length;
  const state = ids.length > 0 && chosen === ids.length ? true : chosen > 0 ? 'indeterminate' : false;
  return (
    <Checkbox
      aria-label={label}
      disabled={ids.length === 0}
      checked={state}
      onCheckedChange={() => selection.toggleMany(ids, state !== true)}
    />
  );
}

/** Bar shown above a table while rows are selected. */
export function SelectionBar({ count, noun, busy, onClear, onDelete }: {
  count: number;
  /** Singular and plural, e.g. ['item', 'items']. */
  noun: [string, string];
  busy?: boolean;
  onClear: () => void;
  onDelete: () => void;
}) {
  if (count === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-border bg-accent-soft px-4 py-2" role="region" aria-label="Selected rows">
      <p className="text-sm font-medium" aria-live="polite">{count} {count === 1 ? noun[0] : noun[1]} selected</p>
      <Button size="sm" variant="ghost" disabled={busy} onClick={onClear}><X className="h-4 w-4" /> Clear</Button>
      <Button size="sm" variant="danger" className="ml-auto" loading={busy} onClick={onDelete}>
        <Trash2 className="h-4 w-4" /> Delete {count} {count === 1 ? noun[0] : noun[1]}
      </Button>
    </div>
  );
}
