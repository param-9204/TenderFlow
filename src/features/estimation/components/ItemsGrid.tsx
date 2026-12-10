import * as React from 'react';
import { toast } from 'sonner';
import { Loader2, Pencil, Trash2 } from 'lucide-react';
import { D, fmtMoney, sum } from '@/lib/money';
import { itemAmounts, type ItemAmounts } from '@/lib/pricing';
import { errorMessage, cn } from '@/lib/utils';
import { MAX_LEN } from '@/lib/validation';
import { Button } from '@/components/ui/button';
import { GridTd, GridTh } from '@/components/ui/grid';
import { LINE_CATEGORY_LABELS, MAX_CONTRACT_YEARS, saveEstimateItem, type EstimateItem, type LineCategory } from '../api';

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

const money = (v: string | ItemAmounts['cost'], currency: string, strong = false) => (
  <span className={cn('tabular whitespace-nowrap', strong && 'font-semibold')}>{fmtMoney(String(v), currency)}</span>
);

const unit = (content: React.ReactNode, suffix: string) => (
  <span className="whitespace-nowrap">{content}<span className="ml-1 text-xs text-muted">{suffix}</span></span>
);

/** Display order of categories in the table; lines keep their own order within a category. */
const CATEGORY_ORDER: Record<LineCategory, number> = { DEVELOPMENT: 0, AMC: 1, OTHER: 2 };
const categoryOf = (i: EstimateItem): LineCategory => i.line_category ?? 'DEVELOPMENT';

/**
 * One cell of a line. Columns are shared by every category; each category fills them from its own fields:
 *   Hours / years:  Development total hours, AMC contract years.
 *   Rate:           Development hourly rate, AMC yearly rate, Other year-wise amount (reference only, not added).
 *   Total cost:     hours × rate, yearly rate × years, or the Other direct amount (editable there).
 * Other has no overhead or tax, so those cells show a dash.
 */
type Cell =
  | { kind: 'field'; field: EditableField; display: React.ReactNode }
  | { kind: 'calc'; display: React.ReactNode }
  | { kind: 'na' };

const HEADERS = ['Hours / years', 'Rate', 'Total cost', 'Overhead %', 'Overhead', 'Cost (with overhead)', 'Tax %', 'Tax', 'Total'] as const;

function lineCells(i: EstimateItem, a: ItemAmounts, currency: string): Cell[] {
  const c = categoryOf(i);
  const total: Cell = { kind: 'calc', display: money(a.total, currency, true) };
  if (c === 'OTHER') {
    const ref = i.yearwise_amount === null || i.yearwise_amount === undefined
      ? <span className="text-muted">—</span>
      : <span title="Year-wise amount: for reference, not added">{unit(money(i.yearwise_amount, currency), '/yr · ref')}</span>;
    return [
      { kind: 'na' },
      { kind: 'field', field: 'yearwise_amount', display: ref },
      { kind: 'field', field: 'fixed_amount', display: money(i.fixed_amount, currency) },
      { kind: 'na' }, { kind: 'na' },
      { kind: 'calc', display: money(a.cost, currency) },
      { kind: 'na' }, { kind: 'na' },
      total,
    ];
  }
  const amc = c === 'AMC';
  const years = i.contract_years ?? 1;
  return [
    amc
      ? { kind: 'field', field: 'contract_years', display: unit(<span className="tabular">{years}</span>, years === 1 ? 'yr' : 'yrs') }
      : { kind: 'field', field: 'total_hours', display: unit(<span className="tabular">{num(i.total_hours)}</span>, 'h') },
    amc
      ? { kind: 'field', field: 'yearly_rate', display: unit(money(i.yearly_rate ?? '0', currency), '/yr') }
      : { kind: 'field', field: 'hourly_rate', display: unit(money(i.hourly_rate, currency), '/h') },
    { kind: 'calc', display: money(a.direct, currency) },
    { kind: 'field', field: 'overhead_pct', display: <span className="tabular">{num(i.overhead_pct)}</span> },
    // Contingency is no longer captured; older lines that carry one show it inside overhead.
    { kind: 'calc', display: money(a.overhead.plus(a.contingency), currency) },
    { kind: 'calc', display: money(a.cost, currency) },
    { kind: 'field', field: 'tax_rate_pct', display: <span className="tabular">{num(i.tax_rate_pct)}</span> },
    { kind: 'calc', display: money(a.tax, currency) },
    total,
  ];
}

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
 * Every line of a version in one grid, ordered Development, AMC, Other, with the version totals in the last row.
 * Click a value to edit it in place: Enter or leaving the cell saves, Escape cancels. One field is saved at a time,
 * then the version totals are recalculated by the database.
 */
export function ItemsGrid({ tenderId, versionId, items, editable, canDelete, currency, onSaved, onEdit, onDelete, deleting }: {
  tenderId: string;
  versionId: string;
  items: EstimateItem[];
  editable: boolean;
  canDelete: boolean;
  currency: string;
  onSaved: () => unknown;
  onEdit: (item: EstimateItem) => void;
  onDelete: (id: string) => void;
  deleting: boolean;
}) {
  const [active, setActive] = React.useState<{ id: string; field: EditableField } | null>(null);
  const [saving, setSaving] = React.useState<{ id: string; field: EditableField } | null>(null);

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

  const rows = React.useMemo(
    () => items
      .map((item, idx) => ({ item, idx }))
      .sort((x, y) => CATEGORY_ORDER[categoryOf(x.item)] - CATEGORY_ORDER[categoryOf(y.item)] || x.idx - y.idx)
      .map(({ item }) => ({ item, amounts: itemAmounts(item) })),
    [items],
  );
  const totals = lineTotals(items);
  const hasHours = items.some((i) => categoryOf(i) === 'DEVELOPMENT');

  const fieldCell = (item: EstimateItem, field: EditableField, display: React.ReactNode, align: 'left' | 'right', key: string) => {
    const isActive = active?.id === item.id && active.field === field;
    const isSaving = saving?.id === item.id && saving.field === field;
    if (!editable) return <GridTd key={key} align={align}>{display}</GridTd>;
    return (
      <GridTd key={key} align={align} editable active={isActive}>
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

  const foot = (content: React.ReactNode, key: string, className?: string) => <GridTd key={key} className={className}>{content}</GridTd>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[1150px] border-collapse text-sm">
        <thead>
          <tr>
            <GridTh align="left" className="w-[18%]">Title</GridTh>
            <GridTh align="left">Category</GridTh>
            {HEADERS.map((h) => <GridTh key={h}>{h}</GridTh>)}
            {editable && <GridTh className="w-20"><span className="sr-only">Actions</span></GridTh>}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ item: i, amounts }) => (
            <tr key={i.id} className="group">
              {fieldCell(i, 'title', <span className={i.title ? 'font-medium' : 'text-muted'}>{i.title ?? 'Untitled item'}</span>, 'left', 'title')}
              <GridTd align="left"><span className="whitespace-nowrap text-muted">{LINE_CATEGORY_LABELS[categoryOf(i)]}</span></GridTd>
              {lineCells(i, amounts, currency).map((c, idx) => {
                const key = HEADERS[idx];
                if (c.kind === 'field') return fieldCell(i, c.field, c.display, 'right', key);
                if (c.kind === 'calc') return <GridTd key={key} computed>{c.display}</GridTd>;
                return <GridTd key={key}><span className="text-muted" aria-label="Not applicable">—</span></GridTd>;
              })}
              {editable && (
                <GridTd align="right">
                  <div className="flex justify-end gap-0.5 px-1.5">
                    <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Edit all fields of ${i.title ?? 'untitled item'}`} title="Edit all fields, category and notes" onClick={() => onEdit(i)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    {canDelete && (
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-danger-ink hover:bg-danger-soft" aria-label={`Delete ${i.title ?? 'untitled item'}`} title="Delete" disabled={deleting} onClick={() => onDelete(i.id)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </GridTd>
              )}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-bg/70 font-semibold">
            <GridTd align="left" colSpan={2}>Total ({items.length} item{items.length === 1 ? '' : 's'})</GridTd>
            {foot(hasHours ? unit(<span className="tabular">{totals.hours.toString()}</span>, 'h') : null, 'hours')}
            {foot(null, 'rate')}
            {foot(money(totals.direct, currency), 'direct')}
            {foot(null, 'overhead-pct')}
            {foot(money(totals.overhead, currency), 'overhead')}
            {foot(money(totals.cost, currency), 'cost')}
            {foot(null, 'tax-pct')}
            {foot(money(totals.tax, currency), 'tax')}
            {foot(<span className="text-base">{money(totals.total, currency, true)}</span>, 'total', 'bg-accent-soft')}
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
