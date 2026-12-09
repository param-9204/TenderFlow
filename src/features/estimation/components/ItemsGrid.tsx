import * as React from 'react';
import { toast } from 'sonner';
import { Loader2, Pencil, Trash2 } from 'lucide-react';
import { D, fmtMoney, sum } from '@/lib/money';
import { itemAmounts, type ItemAmounts } from '@/lib/pricing';
import { errorMessage, cn } from '@/lib/utils';
import { MAX_LEN } from '@/lib/validation';
import { Button } from '@/components/ui/button';
import { GridTd, GridTh } from '@/components/ui/grid';
import { MAX_CONTRACT_YEARS, saveEstimateItem, type EstimateItem, type LineCategory } from '../api';

/** Fields that can be edited in the grid. Amounts are computed by the database and stay read-only. */
type EditableField =
  | 'title' | 'contract_years' | 'total_hours' | 'hourly_rate' | 'yearly_rate' | 'fixed_amount' | 'yearwise_amount'
  | 'overhead_pct' | 'tax_rate_pct';

const LABEL: Record<EditableField, string> = {
  title: 'title', contract_years: 'contract years', total_hours: 'total hours', hourly_rate: 'hourly rate',
  yearly_rate: 'yearly rate', fixed_amount: 'direct amount', yearwise_amount: 'year-wise amount',
  overhead_pct: 'overhead %', tax_rate_pct: 'tax %',
};

/** Hours and percentages without trailing zeros, e.g. "40.00" → "40". */
const num = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? '—' : D(v).toString());

/**
 * Same rules as the item dialog: nothing required, blanks fall back (hours, rates, amounts and percentages 0, title
 * and year-wise amount empty, contract years 1). Returns the value to save, or an error message.
 */
function parse(field: EditableField, raw: string): { value: unknown } | { error: string } {
  const v = raw.trim();
  const decimal = (intDigits: number, decimals: number) => new RegExp(`^\\d{1,${intDigits}}(\\.\\d{1,${decimals}})?$`).test(v);
  switch (field) {
    case 'title':
      return v.length > MAX_LEN.title ? { error: `Up to ${MAX_LEN.title} characters` } : { value: v || null };
    case 'contract_years':
      if (v === '') return { value: 1 };
      return /^\d{1,2}$/.test(v) && Number(v) >= 1 && Number(v) <= MAX_CONTRACT_YEARS
        ? { value: Number(v) } : { error: `Contract: a whole number of years from 1 to ${MAX_CONTRACT_YEARS}` };
    case 'total_hours':
      return v === '' ? { value: '0' } : decimal(12, 2) ? { value: v } : { error: 'Hours: a number of 0 or more, up to 2 decimals' };
    case 'hourly_rate':
    case 'yearly_rate':
      return v === '' ? { value: '0' } : decimal(14, 2) ? { value: v } : { error: 'Rate: a number of 0 or more, up to 2 decimals' };
    case 'fixed_amount':
      return v === '' ? { value: '0' } : decimal(16, 2) ? { value: v } : { error: 'Amount: a number of 0 or more, up to 2 decimals' };
    case 'yearwise_amount':
      return v === '' ? { value: null } : decimal(16, 2) ? { value: v } : { error: 'Amount: a number of 0 or more, up to 2 decimals' };
    case 'overhead_pct':
    case 'tax_rate_pct':
      return v === '' ? { value: '0' } : decimal(3, 4) ? { value: v } : { error: 'Percentage: a number of 0 or more, up to 4 decimals' };
  }
}

const rawValue = (i: EstimateItem, field: EditableField) => {
  const v = i[field];
  if (v === null || v === undefined) return '';
  return field === 'title' || field === 'contract_years' ? String(v) : D(v).toString();
};

/** Columns per line category. Editable columns name a field; the rest are calculated. */
type TotalKey = 'hours' | 'direct' | 'overhead' | 'cost' | 'tax' | 'total';
type Column =
  | { kind: 'field'; field: EditableField; header: string; align: 'left' | 'right'; render: (i: EstimateItem, currency: string) => React.ReactNode; total?: TotalKey }
  | { kind: 'calc'; header: string; render: (i: EstimateItem, a: ItemAmounts, currency: string) => React.ReactNode; total?: TotalKey };

const money = (v: string | ItemAmounts['cost'], currency: string, strong = false) => (
  <span className={cn('tabular whitespace-nowrap', strong && 'font-semibold')}>{fmtMoney(String(v), currency)}</span>
);

const TITLE: Column = {
  kind: 'field', field: 'title', header: 'Title', align: 'left',
  render: (i) => <span className={i.title ? 'font-medium' : 'text-muted'}>{i.title ?? 'Untitled item'}</span>,
};
const YEARS: Column = {
  kind: 'field', field: 'contract_years', header: 'Contract (years)', align: 'right',
  render: (i) => <span className="tabular">{i.contract_years ?? '—'}</span>,
};
const HOURS: Column = { kind: 'field', field: 'total_hours', header: 'Total hours', align: 'right', total: 'hours', render: (i) => <span className="tabular">{num(i.total_hours)}</span> };
const RATE: Column = { kind: 'field', field: 'hourly_rate', header: 'Rate/h', align: 'right', render: (i, c) => money(i.hourly_rate, c) };
const YEARLY_RATE: Column = { kind: 'field', field: 'yearly_rate', header: 'Yearly rate', align: 'right', render: (i, c) => money(i.yearly_rate ?? '0', c) };
const YEARWISE: Column = {
  kind: 'field', field: 'yearwise_amount', header: 'Year-wise amount', align: 'right',
  render: (i, c) => (i.yearwise_amount === null || i.yearwise_amount === undefined ? <span className="text-muted">—</span> : money(i.yearwise_amount, c)),
};
const DIRECT_AMOUNT: Column = { kind: 'field', field: 'fixed_amount', header: 'Direct amount', align: 'right', total: 'direct', render: (i, c) => money(i.fixed_amount, c) };
const OVERHEAD_PCT: Column = { kind: 'field', field: 'overhead_pct', header: 'Overhead %', align: 'right', render: (i) => <span className="tabular">{num(i.overhead_pct)}</span> };
const TAX_PCT: Column = { kind: 'field', field: 'tax_rate_pct', header: 'Tax %', align: 'right', render: (i) => <span className="tabular">{num(i.tax_rate_pct)}</span> };
const DIRECT: Column = { kind: 'calc', header: 'Direct', total: 'direct', render: (i, _a, c) => money(i.direct_amount, c) };
const TOTAL_RATE: Column = { kind: 'calc', header: 'Total rate', total: 'direct', render: (i, _a, c) => money(i.direct_amount, c) };
// Contingency is no longer captured; older lines that carry one show it inside overhead.
const OVERHEAD: Column = { kind: 'calc', header: 'Overhead', total: 'overhead', render: (_i, a, c) => money(a.overhead.plus(a.contingency), c) };
const COST: Column = { kind: 'calc', header: 'Cost', total: 'cost', render: (_i, a, c) => money(a.cost, c) };
const TAX: Column = { kind: 'calc', header: 'Tax', total: 'tax', render: (_i, a, c) => money(a.tax, c) };
const TOTAL: Column = { kind: 'calc', header: 'Total', total: 'total', render: (_i, a, c) => money(a.total, c, true) };

const COLUMNS: Record<LineCategory, Column[]> = {
  DEVELOPMENT: [TITLE, HOURS, RATE, DIRECT, OVERHEAD_PCT, OVERHEAD, COST, TAX_PCT, TAX, TOTAL],
  AMC: [TITLE, YEARS, YEARLY_RATE, TOTAL_RATE, OVERHEAD_PCT, OVERHEAD, COST, TAX_PCT, TAX, TOTAL],
  // Other: no overhead or tax, so the total is the direct amount.
  OTHER: [TITLE, DIRECT_AMOUNT, YEARWISE, TOTAL],
};

/** Totals for a set of lines, from the same per-line amounts the rows show. */
export function lineTotals(items: EstimateItem[]) {
  const amounts = items.map((i) => itemAmounts(i));
  return {
    hours: sum(items.map((i) => i.total_hours)),
    direct: sum(amounts.map((a) => a.direct)),
    overhead: sum(amounts.map((a) => a.overhead.plus(a.contingency))),
    cost: sum(amounts.map((a) => a.cost)),
    tax: sum(amounts.map((a) => a.tax)),
    total: sum(amounts.map((a) => a.total)),
  };
}

/**
 * Lines of one category as a grid. Click a value to edit it in place: Enter or leaving the cell saves, Escape cancels.
 * One field is saved at a time, then the version totals are recalculated by the database.
 */
export function ItemsGrid({ tenderId, versionId, category, items, editable, currency, onSaved, onEdit, onDelete, deleting }: {
  tenderId: string;
  versionId: string;
  category: LineCategory;
  items: EstimateItem[];
  editable: boolean;
  currency: string;
  onSaved: () => unknown;
  onEdit: (item: EstimateItem) => void;
  onDelete: (id: string) => void;
  deleting: boolean;
}) {
  const [active, setActive] = React.useState<{ id: string; field: EditableField } | null>(null);
  const [saving, setSaving] = React.useState<{ id: string; field: EditableField } | null>(null);
  const columns = COLUMNS[category];

  async function commit(item: EstimateItem, field: EditableField, raw: string) {
    setActive(null);
    if (raw.trim() === rawValue(item, field)) return;
    const parsed = parse(field, raw);
    if ('error' in parsed) {
      toast.error(parsed.error);
      return;
    }
    setSaving({ id: item.id, field });
    try {
      await saveEstimateItem(tenderId, versionId, item.id, { [field]: parsed.value }, item.sort_order);
      await onSaved();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(null);
    }
  }

  const amounts = items.map((i) => itemAmounts(i));
  const totals = lineTotals(items);

  const cell = (item: EstimateItem, field: EditableField, display: React.ReactNode, align: 'left' | 'right') => {
    const isActive = active?.id === item.id && active.field === field;
    const isSaving = saving?.id === item.id && saving.field === field;
    if (!editable) return <GridTd key={field} align={align}>{display}</GridTd>;
    return (
      <GridTd key={field} align={align} editable active={isActive}>
        {isActive ? (
          <CellEditor item={item} field={field} align={align} onCommit={(v) => commit(item, field, v)} onCancel={() => setActive(null)} />
        ) : (
          <button
            type="button"
            disabled={!!saving}
            onClick={() => setActive({ id: item.id, field })}
            className={cn('flex w-full items-center gap-1.5 px-3 py-2.5 hover:bg-accent-soft focus-visible:bg-accent-soft focus-visible:outline-none', align === 'right' ? 'justify-end text-right' : 'text-left')}
            aria-label={`Edit ${LABEL[field]} of ${item.title ?? 'untitled item'}`}
          >
            {isSaving && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted" aria-hidden />}
            <span className={cn('min-w-0', isSaving && 'opacity-50')}>{display}</span>
          </button>
        )}
      </GridTd>
    );
  };

  return (
    <div className="overflow-x-auto">
      <table className={cn("w-full border-collapse text-sm", columns.length > 5 && "min-w-[1000px]")}>
        <thead>
          <tr>
            {columns.map((c) => (
              <GridTh key={c.header} align={c.kind === 'field' ? c.align : 'right'} className={c.kind === 'field' && c.field === 'title' ? 'w-[20%]' : undefined}>{c.header}</GridTh>
            ))}
            {editable && <GridTh className="w-20"><span className="sr-only">Actions</span></GridTh>}
          </tr>
        </thead>
        <tbody>
          {items.map((i, idx) => (
            <tr key={i.id} className="group">
              {columns.map((c) => c.kind === 'field'
                ? cell(i, c.field, c.render(i, currency), c.align)
                : <GridTd key={c.header} computed>{c.render(i, amounts[idx], currency)}</GridTd>)}
              {editable && (
                <GridTd align="right">
                  <div className="flex justify-end gap-0.5 px-1.5">
                    <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Edit all fields of ${i.title ?? 'untitled item'}`} title="Edit all fields, category and notes" onClick={() => onEdit(i)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8 text-danger-ink hover:bg-danger-soft" aria-label={`Delete ${i.title ?? 'untitled item'}`} title="Delete" disabled={deleting} onClick={() => onDelete(i.id)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </GridTd>
              )}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-bg/70 font-semibold">
            {columns.map((c, idx) => {
              if (idx === 0) return <GridTd key={c.header} align="left">Total ({items.length} item{items.length === 1 ? '' : 's'})</GridTd>;
              if (c.total === 'hours') return <GridTd key={c.header}><span className="tabular">{totals.hours.toString()}</span></GridTd>;
              if (c.total) return <GridTd key={c.header}>{money(totals[c.total], currency)}</GridTd>;
              return <GridTd key={c.header} />;
            })}
            {editable && <GridTd />}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function CellEditor({ item, field, align, onCommit, onCancel }: {
  item: EstimateItem;
  field: EditableField;
  align: 'left' | 'right';
  onCommit: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = React.useState(() => rawValue(item, field));
  const done = React.useRef(false);
  const finish = (fn: () => void) => {
    if (done.current) return;
    done.current = true;
    fn();
  };
  const cls = cn('h-10 w-full bg-surface px-3 text-sm focus:outline-none', align === 'right' && 'text-right tabular');

  return (
    <input
      autoFocus
      aria-label={LABEL[field]}
      className={cls}
      value={value}
      maxLength={field === 'title' ? MAX_LEN.title : 20}
      inputMode={field === 'title' ? 'text' : field === 'contract_years' ? 'numeric' : 'decimal'}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(() => onCommit(value))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); finish(() => onCommit(value)); }
        if (e.key === 'Escape') { e.preventDefault(); finish(onCancel); }
      }}
    />
  );
}
