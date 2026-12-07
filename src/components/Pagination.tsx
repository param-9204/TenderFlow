import * as React from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form-controls';

/** Page sizes offered everywhere; URL values outside this list fall back to the default. */
export const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

export interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: number[];
  label?: string;
  className?: string;
}

function getPageNumbers(page: number, totalPages: number): (number | 'ellipsis')[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i);
  }
  const pages: (number | 'ellipsis')[] = [0];
  const start = Math.max(1, page - 1);
  const end = Math.min(totalPages - 2, page + 1);
  if (start > 1) pages.push('ellipsis');
  for (let i = start; i <= end; i++) pages.push(i);
  if (end < totalPages - 2) pages.push('ellipsis');
  pages.push(totalPages - 1);
  return pages;
}

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = PAGE_SIZE_OPTIONS,
  label = 'entries',
  className,
}: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const from = total === 0 ? 0 : safePage * pageSize + 1;
  const to = Math.min(total, (safePage + 1) * pageSize);
  const items = getPageNumbers(safePage, totalPages);

  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 border-t border-border px-3 py-2.5 text-sm text-muted',
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span>
          {total === 0 ? `0 ${label}` : `Showing ${from}–${to} of ${total} ${label}`}
        </span>
        {onPageSizeChange && (
          <label className="inline-flex items-center gap-1.5 text-xs">
            <span>Rows:</span>
            <Select
              aria-label="Rows per page"
              value={String(pageSize)}
              onValueChange={(v) => onPageSizeChange(Number(v))}
              options={pageSizeOptions.map((n) => ({ value: String(n), label: n }))}
              className="h-8 w-auto min-w-[4.5rem] px-2 text-xs"
            />
          </label>
        )}
      </div>

      <nav aria-label="Pagination" className="flex flex-wrap items-center gap-1">
        <Button
          size="sm"
          variant="outline"
          className="h-8 w-8 p-0"
          aria-label="First page"
          disabled={safePage === 0}
          onClick={() => onPageChange(0)}
        >
          <ChevronsLeft className="h-4 w-4" />
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-8 px-2"
          aria-label="Previous page"
          disabled={safePage === 0}
          onClick={() => onPageChange(safePage - 1)}
        >
          <ChevronLeft className="h-4 w-4" />
          <span className="hidden sm:inline">Prev</span>
        </Button>

        {items.map((item, idx) =>
          item === 'ellipsis' ? (
            <span key={`e-${idx}`} className="px-1.5 text-xs select-none" aria-hidden="true">
              …
            </span>
          ) : (
            <Button
              key={item}
              size="sm"
              variant={item === safePage ? 'default' : 'outline'}
              className="h-8 min-w-[2rem] px-2"
              aria-label={`Page ${item + 1}`}
              aria-current={item === safePage ? 'page' : undefined}
              onClick={() => onPageChange(item)}
            >
              {item + 1}
            </Button>
          ),
        )}

        <Button
          size="sm"
          variant="outline"
          className="h-8 px-2"
          aria-label="Next page"
          disabled={safePage + 1 >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
        >
          <span className="hidden sm:inline">Next</span>
          <ChevronRight className="h-4 w-4" />
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-8 w-8 p-0"
          aria-label="Last page"
          disabled={safePage + 1 >= totalPages}
          onClick={() => onPageChange(totalPages - 1)}
        >
          <ChevronsRight className="h-4 w-4" />
        </Button>
      </nav>
    </div>
  );
}

/** Client-side pagination state that resets/clamps safely when the underlying list changes. */
export function useClientPagination<T>(rows: T[], defaultPageSize = 25) {
  const [page, setPage] = React.useState(0);
  const [pageSize, setPageSizeState] = React.useState(defaultPageSize);
  const total = rows.length;
  const maxPage = Math.max(0, Math.ceil(total / pageSize) - 1);
  const safePage = Math.min(page, maxPage);

  const pagedRows = React.useMemo(
    () => rows.slice(safePage * pageSize, safePage * pageSize + pageSize),
    [rows, safePage, pageSize],
  );

  const setPageSize = React.useCallback((next: number) => {
    setPageSizeState(next);
    setPage(0);
  }, []);

  return { page: safePage, setPage, pageSize, setPageSize, total, pagedRows };
}
