import * as React from 'react';
import { toast } from 'sonner';
import { Loader2, Pencil, Trash2 } from 'lucide-react';
import { D, fmtMoney, sum } from '@/lib/money';
import { itemAmounts } from '@/lib/pricing';
import { errorMessage, cn } from '@/lib/utils';
import { MAX_LEN } from '@/lib/validation';
import { Button } from '@/components/ui/button';
import { GridTd, GridTh } from '@/components/ui/grid';
import { ROLES, roleLabel, saveEstimateItem, type EstimateItem } from '../api';

const MAX_DEVELOPERS = 500;

/** Fields that can be edited in the grid. Amounts are computed by the database and stay read-only. */
type EditableField = 'title' | 'role' | 'total_hours' | 'developers' | 'hourly_rate' | 'overhead_pct' | 'tax_rate_pct';

const LABEL: Record<EditableField, string> = {
  title: 'title', role: 'role', total_hours: 'total hours', developers: 'developers',
  hourly_rate: 'hourly rate', overhead_pct: 'overhead %', tax_rate_pct: 'tax %',
};

/** Hours and percentages without trailing zeros, e.g. "40.00" → "40". */
const num = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? '—' : D(v).toString());

/**
 * Same rules as the item dialog: nothing required, blanks fall back (hours 0, developers 1, rate 0,
 * percentages 0, title empty). Returns the value to save, or an error message.
 */
function parse(field: EditableField, raw: string): { value: unknown } | { error: string } {
  const v = raw.trim();
  const decimal = (intDigits: number, decimals: number) => new RegExp(`^\\d{1,${intDigits}}(\\.\\d{1,${decimals}})?$`).test(v);
  switch (field) {
    case 'title':
      return v.length > MAX_LEN.title ? { error: `Up to ${MAX_LEN.title} characters` } : { value: v || null };
    case 'role':
      return (ROLES as readonly string[]).includes(v) ? { value: v } : { error: 'Choose a role' };
    case 'total_hours':
      return v === '' ? { value: '0' } : decimal(12, 2) ? { value: v } : { error: 'Hours: a number of 0 or more, up to 2 decimals' };
    case 'developers':
      if (v === '') return { value: 1 };
      return /^\d{1,6}$/.test(v) && Number(v) >= 1 && Number(v) <= MAX_DEVELOPERS ? { value: Number(v) } : { error: `Developers: a whole number from 1 to ${MAX_DEVELOPERS}` };
    case 'hourly_rate':
      return v === '' ? { value: '0' } : decimal(16, 2) ? { value: v } : { error: 'Rate: a number of 0 or more, up to 2 decimals' };
    case 'overhead_pct':
    case 'tax_rate_pct':
      return v === '' ? { value: '0' } : decimal(3, 4) ? { value: v } : { error: 'Percentage: a number of 0 or more, up to 4 decimals' };
  }
}

const rawValue = (i: EstimateItem, field: EditableField) => {
  const v = i[field];
  if (v === null || v === undefined) return '';
  return field === 'title' || field === 'role' || field === 'developers' ? String(v) : D(v).toString();
};

/**
 * Effort lines as a grid. Click a value to edit it in place: Enter or leaving the cell saves, Escape cancels.
 * One field is saved at a time, then the version totals are recalculated by the database.
 */
export function ItemsGrid({ tenderId, versionId, items, editable, currency, onSaved, onEdit, onDelete, deleting }: {
  tenderId: string;
  versionId: string;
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
  const totals = {
    hours: sum(items.map((i) => i.total_hours)),
    direct: sum(items.map((i) => i.direct_amount)),
    overhead: sum(items.map((i) => D(i.overhead_amount).plus(D(i.contingency_amount)))),
    cost: sum(amounts.map((a) => a.cost)),
  };

  const cell = (item: EstimateItem, field: EditableField, display: React.ReactNode, align: 'left' | 'right' = 'right') => {
    const isActive = active?.id === item.id && active.field === field;
    const isSaving = saving?.id === item.id && saving.field === field;
    if (!editable) return <GridTd align={align}>{display}</GridTd>;
    return (
      <GridTd align={align} editable active={isActive}>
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
      <table className="w-full min-w-[1100px] border-collapse text-sm">
        <thead>
          <tr>
            <GridTh align="left" className="w-[18%]">Title</GridTh>
            <GridTh align="left">Role</GridTh>
            <GridTh>Total hours</GridTh>
            <GridTh>Devs</GridTh>
            <GridTh>Hours/dev</GridTh>
            <GridTh>Rate/h</GridTh>
            <GridTh>Direct</GridTh>
            <GridTh>Overhead %</GridTh>
            <GridTh>Overhead</GridTh>
            <GridTh>Cost</GridTh>
            <GridTh>Tax %</GridTh>
            <GridTh>Duration (days)</GridTh>
            {editable && <GridTh className="w-20"><span className="sr-only">Actions</span></GridTh>}
          </tr>
        </thead>
        <tbody>
          {items.map((i, idx) => {
            const a = amounts[idx];
            return (
              <tr key={i.id} className="group">
                {cell(i, 'title', <span className={i.title ? 'font-medium' : 'text-muted'}>{i.title ?? 'Untitled item'}</span>, 'left')}
                {cell(i, 'role', <span className="whitespace-nowrap">{roleLabel(i.role)}</span>, 'left')}
                {cell(i, 'total_hours', <span className="tabular">{num(i.total_hours)}</span>)}
                {cell(i, 'developers', <span className="tabular">{i.developers}</span>)}
                <GridTd computed><span className="tabular">{num(i.hours_per_dev)}</span></GridTd>
                {cell(i, 'hourly_rate', <span className="tabular whitespace-nowrap">{fmtMoney(i.hourly_rate, currency)}</span>)}
                <GridTd computed><span className="tabular whitespace-nowrap">{fmtMoney(i.direct_amount, currency)}</span></GridTd>
                {cell(i, 'overhead_pct', <span className="tabular">{num(i.overhead_pct)}</span>)}
                <GridTd computed><span className="tabular whitespace-nowrap">{fmtMoney(D(i.overhead_amount).plus(D(i.contingency_amount)).toString(), currency)}</span></GridTd>
                <GridTd computed><span className="tabular font-semibold whitespace-nowrap">{fmtMoney(a.cost.toString(), currency)}</span></GridTd>
                {cell(i, 'tax_rate_pct', <span className="tabular">{num(i.tax_rate_pct)}</span>)}
                <GridTd computed><span className="tabular">{a.durationDays.toFixed(1)}</span></GridTd>
                {editable && (
                  <GridTd align="right">
                    <div className="flex justify-end gap-0.5 px-1.5">
                      <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Edit all fields of ${i.title ?? 'untitled item'}`} title="Edit all fields and notes" onClick={() => onEdit(i)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-danger-ink hover:bg-danger-soft" aria-label={`Delete ${i.title ?? 'untitled item'}`} title="Delete" disabled={deleting} onClick={() => onDelete(i.id)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </GridTd>
                )}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="bg-bg/70 font-semibold">
            <GridTd align="left" colSpan={2}>Total ({items.length} item{items.length === 1 ? '' : 's'})</GridTd>
            <GridTd><span className="tabular">{totals.hours.toString()}</span></GridTd>
            <GridTd colSpan={3} />
            <GridTd><span className="tabular whitespace-nowrap">{fmtMoney(totals.direct.toString(), currency)}</span></GridTd>
            <GridTd />
            <GridTd><span className="tabular whitespace-nowrap">{fmtMoney(totals.overhead.toString(), currency)}</span></GridTd>
            <GridTd><span className="tabular whitespace-nowrap">{fmtMoney(totals.cost.toString(), currency)}</span></GridTd>
            <GridTd colSpan={editable ? 3 : 2} />
          </tr>
        </tfoot>
      </table>
      {editable && <p className="border-t border-border px-4 py-2 text-xs text-muted">Click a value to change it. Enter saves, Esc cancels. Grey columns are calculated.</p>}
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

  if (field === 'role') {
    return (
      <select
        autoFocus
        aria-label="Role"
        className={cls}
        value={value}
        onChange={(e) => finish(() => onCommit(e.target.value))}
        onBlur={() => finish(onCancel)}
        onKeyDown={(e) => e.key === 'Escape' && finish(onCancel)}
      >
        {ROLES.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
      </select>
    );
  }
  return (
    <input
      autoFocus
      aria-label={LABEL[field]}
      className={cls}
      value={value}
      maxLength={field === 'title' ? MAX_LEN.title : 20}
      inputMode={field === 'title' ? 'text' : field === 'developers' ? 'numeric' : 'decimal'}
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
