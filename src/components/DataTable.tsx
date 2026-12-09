import { flexRender, getCoreRowModel, useReactTable, type ColumnDef, type SortingState } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { Pagination } from '@/components/Pagination';
import { Td, Th } from '@/components/ui/layout';
import { clickableRow } from '@/lib/clickableRow';

interface DataTableProps<T> {
  columns: ColumnDef<T, unknown>[];
  data: T[];
  total?: number;
  page?: number;
  pageSize?: number;
  onPageChange?: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  sorting?: SortingState;
  onSortingChange?: (s: SortingState) => void;
  onRowClick?: (row: T) => void;
  /**
   * Scroll the rows inside the table (vertical and horizontal scroll bars) with the header row kept in view.
   * Value is a CSS max-height, e.g. 'calc(100vh - 20rem)'. Without it the table grows with the page.
   */
  scrollHeight?: string;
}

/** Server-driven table: sorting and pagination are handled by the caller's query. */
export function DataTable<T>({ columns, data, total, page = 0, pageSize = 25, onPageChange, onPageSizeChange, sorting, onSortingChange, onRowClick, scrollHeight }: DataTableProps<T>) {
  // TanStack Table returns non-memoizable functions; the component is intentionally not compiler-memoized.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data,
    // Sorting is done by the caller's query, but TanStack only lets a column sort when it has an accessor. Columns
    // that render a custom cell get a placeholder one. A string keeps the default first click ascending; a column
    // sets sortDescFirst to start descending.
    columns: columns.map((c) => ('accessorFn' in c || 'accessorKey' in c ? c : { ...c, accessorFn: () => '' }) as ColumnDef<T, unknown>),
    getCoreRowModel: getCoreRowModel(),
    manualSorting: true,
    manualPagination: true,
    state: { sorting: sorting ?? [] },
    onSortingChange: (updater) => {
      if (!onSortingChange) return;
      onSortingChange(typeof updater === 'function' ? updater(sorting ?? []) : updater);
    },
  });

  return (
    <div>
      {/* One scroll container for both directions, so the sticky header stays attached to it. */}
      <div className="overflow-auto overscroll-contain" style={scrollHeight ? { maxHeight: scrollHeight } : undefined}>
      <table className="w-full border-collapse text-sm">
        <thead>
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id}>
              {hg.headers.map((h) => {
                const sortable = !!onSortingChange && h.column.getCanSort();
                const dir = h.column.getIsSorted();
                return (
                  <Th key={h.id} className={scrollHeight ? 'sticky top-0 z-10 bg-bg shadow-[inset_0_-1px_0_var(--color-border)]' : undefined} aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : undefined}>
                    {sortable ? (
                      <button
                        type="button"
                        className={'group inline-flex items-center gap-1 uppercase hover:text-ink ' + (dir ? 'text-ink' : '')}
                        onClick={h.column.getToggleSortingHandler()}
                        title={dir === 'asc' ? 'Sorted ascending. Click for descending' : dir === 'desc' ? 'Sorted descending. Click to clear' : 'Click to sort'}
                      >
                        {flexRender(h.column.columnDef.header, h.getContext())}
                        {dir === 'asc' ? <ArrowUp className="h-3.5 w-3.5 text-accent-strong" aria-hidden />
                          : dir === 'desc' ? <ArrowDown className="h-3.5 w-3.5 text-accent-strong" aria-hidden />
                          : <ArrowUpDown className="h-3 w-3 opacity-40 group-hover:opacity-100" aria-hidden />}
                      </button>
                    ) : (
                      flexRender(h.column.columnDef.header, h.getContext())
                    )}
                  </Th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr key={row.id} {...(onRowClick ? clickableRow(() => onRowClick(row.original)) : {})}>
              {row.getVisibleCells().map((cell) => (
                <Td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</Td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      {onPageChange && total !== undefined && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={total}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
          label="records"
        />
      )}
    </div>
  );
}
