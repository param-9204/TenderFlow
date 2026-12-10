import * as React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import { Download, Plus, Search } from 'lucide-react';
import { useAuth } from '@/app/auth';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Select } from '@/components/ui/form-controls';
import { Badge, Card } from '@/components/ui/layout';
import { DatePicker } from '@/components/ui/date-picker';
import { DataTable } from '@/components/DataTable';
import { PAGE_SIZE_OPTIONS } from '@/components/Pagination';
import { StageProgress } from '@/components/StageProgress';
import { EmptyState, ErrorState, LoadingState, PageHeader } from '@/components/common';
import { daysRemaining, fmtDate, fmtDateTime, localInputToIso } from '@/lib/dates';
import { fmtMoney } from '@/lib/money';
import { humanize, statusLabel } from '@/lib/status';
import { downloadText, toCsv } from '@/lib/csv';
import { isFinal } from '@/lib/workflow';
import { cn } from '@/lib/utils';
import { useAction } from '@/lib/useAction';
import { CATEGORIES, OVERALL_STATUSES, categoriesLabel, categoryLabel, PRIORITIES, type TenderListRow } from '@/types/tender';
import { useProfiles } from '@/features/users/api';
import { TenderDocsCell } from '@/features/documents/TenderDocsCell';
import { fetchTendersForExport, useTenderList, type TenderFilters } from './api';

const FILTER_KEYS = ['q', 'status', 'category', 'priority', 'manager', 'from', 'to', 'sort', 'dir'] as const;
const DEFAULT_PAGE_SIZE = 25;

/** Page index from the URL: a whole number of 0 or more, else 0. */
function parsePage(raw: string | null): number {
  const n = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/** Page size from the URL, limited to the offered options. */
function parsePageSize(raw: string | null): number {
  const n = Number.parseInt(raw ?? '', 10);
  return PAGE_SIZE_OPTIONS.includes(n) ? n : DEFAULT_PAGE_SIZE;
}

export function DeadlineCell({ iso, tz, done }: { iso: string | null; tz: string; done?: boolean }) {
  const d = daysRemaining(iso, tz);
  if (!iso) return <span className="text-muted">Not set</span>;
  return (
    <div className="whitespace-nowrap">
      <div className="tabular">{fmtDate(iso, tz)}</div>
      <div className="text-xs text-muted tabular">{fmtDateTime(iso, tz).split(', ')[1]}</div>
      {!done && d !== null && (
        <Badge className="mt-1" tone={d < 0 ? 'danger' : d <= 3 ? 'warning' : 'neutral'}>
          {d < 0 ? `${-d}d overdue` : d === 0 ? 'Due today' : `${d}d left`}
        </Badge>
      )}
    </div>
  );
}

/** Third-party collaboration: the partner's name. Shown only when collaboration is yes; older tenders may have no name yet. */
export function ThirdPartyCell({ name }: { name: string | null }) {
  if (!name) return <span className="text-xs text-muted">Name not set</span>;
  return <div className="line-clamp-2 max-w-[14rem] break-words" title={name}>{name}</div>;
}

export function TenderListPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { can, isAdmin } = useAuth();
  const profiles = useProfiles({ activeOnly: true, enabled: isAdmin });
  const page = parsePage(params.get('page'));
  const pageSize = parsePageSize(params.get('pageSize'));
  const filters: TenderFilters = Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) ?? undefined]));
  filters.archived = params.get('archived') === '1';
  const [search, setSearch] = React.useState(filters.q ?? '');
  const list = useTenderList(filters, page, pageSize);

  function setFilter(key: string, value: string | undefined) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('page');
    setParams(next, { replace: true });
  }

  React.useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get('q') ?? '') !== search) setFilter('q', search || undefined);
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const sorting: SortingState = filters.sort ? [{ id: filters.sort, desc: filters.dir === 'desc' }] : [];

  const columns: ColumnDef<TenderListRow, unknown>[] = [
    {
      id: 'title',
      header: 'Tender',
      // Sorts by when the tender was added (newest first on the first click).
      sortDescFirst: true,
      cell: ({ row: { original: r } }) => (
        <div className="max-w-xs min-w-52">
          <div className="flex items-center gap-2 font-mono text-[11px] text-muted">
            {r.internal_number}
            {r.is_demo && <Badge tone="warning" dot={false} className="px-1.5 py-0 font-sans text-[10px]">Demo</Badge>}
          </div>
          <div className="mt-0.5 leading-snug font-semibold">{r.title}</div>
          <div className="mt-0.5 text-xs text-muted">{r.buyer_reference ?? 'No reference'}</div>
        </div>
      ),
    },
    {
      id: 'buyer_name',
      header: 'Buyer',
      cell: ({ row: { original: r } }) => (
        <div className="max-w-56 min-w-40">
          <div>{r.buyer_name}</div>
          <div className="mt-0.5 text-xs text-muted">
            {[categoriesLabel(r.categories, r.category), [r.city, r.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}
          </div>
        </div>
      ),
    },
    {
      id: 'estimated_value',
      sortDescFirst: true,
      header: 'Value',
      cell: ({ row: { original: r } }) => <span className="tabular whitespace-nowrap">{r.estimated_value ? fmtMoney(r.estimated_value, r.currency) : <span className="text-muted">—</span>}</span>,
    },
    {
      id: 'submission_deadline_at',
      header: 'Last day to submit',
      cell: ({ row: { original: r } }) => <DeadlineCell iso={r.submission_deadline_at} tz={r.timezone} done={isFinal(r.overall_status)} />,
    },
    {
      id: 'document_count',
      header: 'Documents',
      sortDescFirst: true,
      cell: ({ row: { original: r } }) => (
        <TenderDocsCell tenderId={r.id} title={r.title} status={r.overall_status} count={r.document_count} />
      ),
    },
    {
      id: 'third_party_collaboration',
      header: 'Third party',
      sortDescFirst: true,
      // Blank when there is no third-party collaboration.
      cell: ({ row: { original: r } }) => (r.third_party_collaboration ? <ThirdPartyCell name={r.third_party_name} /> : null),
    },
    { id: 'overall_status', header: 'Progress', cell: ({ row: { original: r } }) => <StageProgress row={r} /> },
    {
      id: 'priority',
      sortDescFirst: true,
      header: 'Priority',
      cell: ({ row: { original: r } }) =>
        r.priority === 'HIGH' || r.priority === 'CRITICAL'
          ? <Badge tone={r.priority === 'CRITICAL' ? 'danger' : 'warning'}>{humanize(r.priority)}</Badge>
          : <span className="text-muted">{humanize(r.priority)}</span>,
    },
    { id: 'updated_at', sortDescFirst: true, header: 'Updated', cell: ({ row: { original: r } }) => <span className="text-xs whitespace-nowrap text-muted tabular">{fmtDateTime(r.updated_at)}</span> },
  ];

  const exportCsv = useAction(async () => {
      const rows = await fetchTendersForExport(filters);
      const csv = toCsv(rows.map((r) => ({
        ...r, overall_status: statusLabel(r.overall_status), categories: categoriesLabel(r.categories, r.category),
        third_party_collaboration: r.third_party_collaboration ? 'Yes' : 'No',
        third_party_name: r.third_party_collaboration ? (r.third_party_name ?? '') : '',
      })) as unknown as Record<string, unknown>[], [
        { key: 'internal_number', label: 'ID' }, { key: 'title', label: 'Title' }, { key: 'buyer_name', label: 'Buyer' },
        { key: 'buyer_reference', label: 'Reference' }, { key: 'categories', label: 'Categories' }, { key: 'third_party_collaboration', label: 'Third-party collaboration' }, { key: 'third_party_name', label: 'Third party' }, { key: 'city', label: 'City' },
        { key: 'state', label: 'State' }, { key: 'estimated_value', label: 'Estimated value' }, { key: 'currency', label: 'Currency' },
        { key: 'submission_deadline_at', label: 'Submission deadline (UTC)' }, { key: 'overall_status', label: 'Status' },
        { key: 'manager_name', label: 'Owner' }, { key: 'priority', label: 'Priority' }, { key: 'stopped_reason', label: 'Stopped reason' },
      ]);
      downloadText(`tenders-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  });

  const setDate = (key: 'from' | 'to', value: string) => {
    const next = new URLSearchParams(params);
    const dateKey = key === 'from' ? 'fromDate' : 'toDate';
    if (value) {
      next.set(dateKey, value);
      next.set(key, localInputToIso(`${value}T${key === 'from' ? '00:00' : '23:59'}`)!);
    } else {
      next.delete(dateKey);
      next.delete(key);
    }
    next.delete('page');
    setParams(next, { replace: true });
  };

  return (
    <div>
      <PageHeader
        title="Tenders"
        description={isAdmin ? 'Every tender, from intake to submission.' : 'Tenders you have been added to.'}
        actions={
          <>
            <Button variant="outline" loading={exportCsv.isPending} onClick={() => exportCsv.mutate()}><Download className="h-4 w-4" /> Export CSV</Button>
            {can('tenders', 'create') && <Button onClick={() => navigate('/tenders/new')}><Plus className="h-4 w-4" /> New tender</Button>}
          </>
        }
      />

      <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
        {[undefined, ...OVERALL_STATUSES].map((s) => {
          const active = (filters.status ?? undefined) === s;
          return (
            <button
              key={s ?? 'all'}
              onClick={() => setFilter('status', s)}
              aria-pressed={active}
              className={cn(
                'rounded-full border px-3 py-1 text-[13px] transition-colors',
                active ? 'border-ink bg-ink text-white' : 'border-border-strong bg-surface text-ink hover:border-ink',
              )}
            >
              {s ? statusLabel(s) : 'All'}
            </button>
          );
        })}
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <div className="relative min-w-60 flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-faint" />
            <Input className="pl-9" placeholder="Search ID, title, buyer or reference" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search tenders" />
          </div>
          <Select
            className="w-44"
            value={filters.category ?? ''}
            onValueChange={(v) => setFilter('category', v)}
            aria-label="Category"
            options={[{ value: '', label: 'All categories' }, ...CATEGORIES.map((s) => ({ value: s, label: categoryLabel(s) }))]}
          />
          <Select
            className="w-36"
            value={filters.priority ?? ''}
            onValueChange={(v) => setFilter('priority', v)}
            aria-label="Priority"
            options={[{ value: '', label: 'All priorities' }, ...PRIORITIES.map((s) => ({ value: s, label: humanize(s) }))]}
          />
          {isAdmin && (
            <Select
              className="w-44"
              value={filters.manager ?? ''}
              onValueChange={(v) => setFilter('manager', v)}
              aria-label="Owner"
              options={[{ value: '', label: 'All owners' }, ...(profiles.data ?? []).map((p) => ({ value: p.id, label: p.full_name || p.email }))]}
            />
          )}
          <div className="flex items-center gap-1.5 text-[13px] text-muted">
            <span>Last day to submit</span>
            <DatePicker className="w-40" placeholder="From" aria-label="Deadline from" value={params.get('fromDate') ?? ''} onChange={(v) => setDate('from', v)} />
            <span>to</span>
            <DatePicker className="w-40" placeholder="To" aria-label="Deadline to" value={params.get('toDate') ?? ''} onChange={(v) => setDate('to', v)} />
          </div>
          <label className="ml-auto flex items-center gap-2 text-[13px]">
            <Checkbox checked={filters.archived} onCheckedChange={(c) => setFilter('archived', c === true ? '1' : undefined)} />
            Archived
          </label>
        </div>
        {list.isLoading ? (
          <div className="p-4"><LoadingState /></div>
        ) : list.error ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : list.data && list.data.rows.length === 0 ? (
          <EmptyState
            title="No tenders match"
            description={isAdmin ? 'Change the filters, or create a tender.' : 'You have not been added to a tender yet. Ask an admin to add you.'}
          />
        ) : (
          <DataTable
            scrollHeight="max(24rem, calc(100vh - 22rem))"
            columns={columns}
            data={list.data?.rows ?? []}
            total={list.data?.total}
            page={page}
            pageSize={pageSize}
            onPageChange={(p) => { const n = new URLSearchParams(params); n.set('page', String(p)); setParams(n); }}
            onPageSizeChange={(ps) => { const n = new URLSearchParams(params); n.set('pageSize', String(ps)); n.delete('page'); setParams(n); }}
            sorting={sorting}
            onSortingChange={(s) => {
              const n = new URLSearchParams(params);
              if (s[0]) { n.set('sort', s[0].id); n.set('dir', s[0].desc ? 'desc' : 'asc'); } else { n.delete('sort'); n.delete('dir'); }
              setParams(n, { replace: true });
            }}
            onRowClick={(r) => navigate(`/tenders/${r.id}`)}
          />
        )}
      </Card>
    </div>
  );
}
