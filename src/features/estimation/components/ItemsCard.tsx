import * as React from 'react';
import { Controller, useForm, useWatch, type Control } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Plus } from 'lucide-react';
import { D, fmtMoney } from '@/lib/money';
import { itemAmounts } from '@/lib/pricing';
import { useAction } from '@/lib/useAction';
import { MAX_LEN, isDecimal, zMoney, zOptionalHours, zPercent, zText } from '@/lib/validation';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/form-controls';
import { Card, CardBody, CardHeader, Dialog } from '@/components/ui/layout';
import { useConfirm } from '@/components/ui/confirm';
import { EmptyState } from '@/components/common';
import {
  LINE_CATEGORIES, LINE_CATEGORY_LABELS, MAX_CONTRACT_YEARS, deleteEstimateItem, saveEstimateItem,
  type EstimateItem, type EstimateVersion, type LineCategory,
} from '../api';
import { ItemsGrid, lineTotals } from './ItemsGrid';

const DEFAULT_TAX_PCT = '18';

const SECTION: Record<LineCategory, string> = {
  DEVELOPMENT: 'Cost = total hours × hourly rate, plus overhead. Tax is added per line.',
  AMC: 'Annual maintenance. Cost = total hours for the whole contract × hourly rate, plus overhead. Tax is added per line.',
  OTHER: 'Cost = total hours × hourly rate + fixed amount, plus overhead. Use the fixed amount for lump sums such as deployment.',
};

const pct = zPercent({ allowEmpty: true });

/**
 * Nothing is required. Blank numbers save as 0 (contract years as none). Format checks stay so the amounts are valid.
 * Contract years apply to AMC lines and the fixed amount to Other lines; the database clears them for other categories.
 */
const itemSchema = z.object({
  title: zText(MAX_LEN.title),
  line_category: z.enum(LINE_CATEGORIES, 'Choose a category'),
  total_hours: zOptionalHours(),
  hourly_rate: zMoney({ allowEmpty: true }),
  fixed_amount: zMoney({ allowEmpty: true }),
  contract_years: z.string().trim().refine(
    (v) => v === '' || (/^\d{1,2}$/.test(v) && Number(v) >= 1 && Number(v) <= MAX_CONTRACT_YEARS),
    `Enter a whole number of years from 1 to ${MAX_CONTRACT_YEARS}`,
  ),
  overhead_pct: pct,
  tax_rate_pct: pct,
  notes: zText(),
});
type ItemValues = z.infer<typeof itemSchema>;

function toForm(i: Partial<EstimateItem>): ItemValues {
  const s = (v: string | number | null | undefined) => (v === null || v === undefined ? '' : String(v));
  const amount = (v: string | null | undefined) => (v === null || v === undefined || D(v).isZero() ? '' : D(v).toString());
  return {
    title: s(i.title),
    line_category: (LINE_CATEGORIES as readonly string[]).includes(i.line_category ?? '') ? i.line_category! : 'DEVELOPMENT',
    total_hours: s(i.total_hours), hourly_rate: s(i.hourly_rate), fixed_amount: amount(i.fixed_amount),
    contract_years: s(i.contract_years), overhead_pct: s(i.overhead_pct), tax_rate_pct: s(i.tax_rate_pct), notes: s(i.notes),
  };
}

/**
 * Estimate lines for one version, in one table per category (Development hours, AMC, Other), editable in place.
 * Amounts are computed by the database; the dialog shows a preview.
 */
export function ItemsCard({ tenderId, version, items, editable, currency, onSaved }: {
  tenderId: string;
  version: EstimateVersion;
  items: EstimateItem[];
  editable: boolean;
  currency: string;
  onSaved: () => unknown;
}) {
  const [editing, setEditing] = React.useState<Partial<EstimateItem> | null>(null);
  const confirm = useConfirm();
  const remove = useAction((id: string) => deleteEstimateItem(version.id, id), { success: 'Item deleted', onSuccess: onSaved });

  async function askRemove(id: string) {
    if (!(await confirm({ title: 'Delete item?', description: 'The item and its amounts are removed from this draft version.', confirmLabel: 'Delete', tone: 'danger' }))) return;
    remove.mutate(id);
  }

  const byCategory = (c: LineCategory) => items.filter((i) => (i.line_category ?? 'DEVELOPMENT') === c);
  const all = lineTotals(items);
  // Older versions may carry a markup; then the summary's tax is on the marked-up price, not the line cost.
  const hasMarkup = !D(version.pricing_pct).isZero();

  // Only categories that have lines get a table.
  const used = LINE_CATEGORIES.filter((c) => byCategory(c).length > 0);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Effort estimate"
          description="Add a line and choose its category: Development hours, AMC or Other. Each category gets its own table."
          actions={editable && (
            <Button size="sm" onClick={() => setEditing({ tax_rate_pct: DEFAULT_TAX_PCT })}>
              <Plus className="h-4 w-4" /> Add item
            </Button>
          )}
        />
        {items.length === 0 && <EmptyState title="No items yet" />}
      </Card>

      {used.map((c) => {
        const rows = byCategory(c);
        return (
          <Card key={c}>
            <CardHeader title={LINE_CATEGORY_LABELS[c]} description={SECTION[c]} />
            <ItemsGrid
              tenderId={tenderId}
              versionId={version.id}
              category={c}
              items={rows}
              editable={editable}
              currency={currency}
              onSaved={onSaved}
              onEdit={setEditing}
              onDelete={askRemove}
              deleting={remove.isPending}
            />
          </Card>
        );
      })}

      {items.length > 0 && (
        <Card>
          <CardHeader title="All lines" description={hasMarkup ? 'Tax here is on the line cost. This version has a markup, so the pricing summary applies tax to the marked-up price.' : undefined} />
          <CardBody>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
              <Total label="Effort (hours)" value={all.hours.toString()} />
              <Total label="Direct cost" value={fmtMoney(all.direct.toString(), currency)} />
              <Total label="Cost (with overhead)" value={fmtMoney(all.cost.toString(), currency)} />
              <Total label="Tax" value={fmtMoney(all.tax.toString(), currency)} />
              <Total label="Total amount" value={fmtMoney(all.total.toString(), currency)} strong />
            </dl>
          </CardBody>
        </Card>
      )}
      {editable && items.length > 0 && <p className="text-xs text-muted">Click a value to change it. Enter saves, Esc cancels. Grey columns are calculated. Use the pencil to change a line's category.</p>}

      {editing && (
        <ItemDialog
          key={editing.id ?? 'new'}
          tenderId={tenderId}
          version={version}
          value={editing}
          sortOrder={items.length}
          currency={currency}
          onClose={() => setEditing(null)}
          onSaved={onSaved}
        />
      )}
    </div>
  );
}

function Total({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={strong ? 'rounded-md bg-accent-soft px-3 py-2' : 'px-3 py-2'}>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={strong ? 'mt-0.5 text-lg font-semibold tabular' : 'mt-0.5 font-medium tabular'}>{value}</dd>
    </div>
  );
}

function ItemDialog({ tenderId, version, value, sortOrder, currency, onClose, onSaved }: {
  tenderId: string;
  version: EstimateVersion;
  value: Partial<EstimateItem>;
  sortOrder: number;
  currency: string;
  onClose: () => void;
  onSaved: () => unknown;
}) {
  const form = useForm<ItemValues>({
    resolver: zodResolver(itemSchema),
    defaultValues: toForm(value),
  });
  const { errors } = form.formState;
  const category = useWatch({ control: form.control, name: 'line_category' });

  const save = useAction(
    (f: ItemValues) => {
      const zero = (v: string) => v || '0';
      const payload: Record<string, unknown> = {
        title: f.title || null,
        line_category: f.line_category,
        total_hours: zero(f.total_hours),
        hourly_rate: zero(f.hourly_rate),
        fixed_amount: f.line_category === 'OTHER' ? zero(f.fixed_amount) : '0',
        contract_years: f.line_category === 'AMC' && f.contract_years ? Number(f.contract_years) : null,
        overhead_pct: zero(f.overhead_pct),
        tax_rate_pct: zero(f.tax_rate_pct),
        notes: f.notes || null,
      };
      return saveEstimateItem(tenderId, version.id, value.id, payload, sortOrder);
    },
    {
      success: 'Item saved',
      onSuccess: async () => {
        await onSaved();
        onClose();
      },
    },
  );

  const decimalInput = (name: 'total_hours' | 'hourly_rate' | 'fixed_amount' | 'overhead_pct' | 'tax_rate_pct', label: string, hint?: string) => (
    <Field label={label} htmlFor={`bi-${name}`} hint={hint} error={errors[name]?.message}>
      <Input id={`bi-${name}`} inputMode="decimal" placeholder="0" aria-invalid={!!errors[name]} {...form.register(name)} />
    </Field>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={value.id ? 'Edit item' : 'New item'} wide
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={form.handleSubmit((f) => save.mutate(f))}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Category" htmlFor="bi-category" error={errors.line_category?.message}>
          <Controller
            control={form.control}
            name="line_category"
            render={({ field }) => (
              <Select
                ref={field.ref}
                id="bi-category"
                name={field.name}
                aria-invalid={!!errors.line_category}
                value={field.value}
                onBlur={field.onBlur}
                onValueChange={field.onChange}
                options={LINE_CATEGORIES.map((c) => ({ value: c, label: LINE_CATEGORY_LABELS[c] }))}
              />
            )}
          />
        </Field>
        <Field label="Title" htmlFor="bi-title" className="sm:col-span-2" error={errors.title?.message}>
          <Input id="bi-title" placeholder="e.g. User login and roles" maxLength={MAX_LEN.title} aria-invalid={!!errors.title} {...form.register('title')} />
        </Field>
        {category === 'AMC' && (
          <Field label="Contract (years)" htmlFor="bi-years" hint="Length of the AMC contract" error={errors.contract_years?.message}>
            <Input id="bi-years" inputMode="numeric" placeholder="e.g. 3" aria-invalid={!!errors.contract_years} {...form.register('contract_years')} />
          </Field>
        )}
        {decimalInput('total_hours', 'Total hours', category === 'AMC' ? 'For the whole contract' : undefined)}
        {decimalInput('hourly_rate', `Hourly rate (${currency})`)}
        {category === 'OTHER' && decimalInput('fixed_amount', `Fixed amount (${currency})`, 'Lump sum added to hours × rate')}
        {decimalInput('overhead_pct', 'Overhead %')}
        {decimalInput('tax_rate_pct', 'Tax rate %')}
        <Preview control={form.control} currency={currency} contingencyPct={value.contingency_pct ?? '0'} />
        <Field label="Notes" htmlFor="bi-notes" className="sm:col-span-3" error={errors.notes?.message}>
          <Textarea id="bi-notes" aria-invalid={!!errors.notes} {...form.register('notes')} />
        </Field>
      </div>
    </Dialog>
  );
}

const DECIMAL_FIELDS = ['total_hours', 'hourly_rate', 'fixed_amount', 'overhead_pct', 'tax_rate_pct'] as const;

/** Live amounts while typing. Shown only when every number is valid, so Decimal never sees bad input. */
function Preview({ control, currency, contingencyPct }: { control: Control<ItemValues>; currency: string; contingencyPct: string }) {
  const values = useWatch({ control });
  const valid = DECIMAL_FIELDS.every((k) => {
    const v = (values[k] ?? '').trim();
    return v === '' || isDecimal(v);
  });
  if (!valid) {
    return <p className="rounded-md border border-dashed border-border-strong px-4 py-3 text-sm text-muted sm:col-span-3">Enter valid numbers to see the amounts.</p>;
  }
  const n = (k: (typeof DECIMAL_FIELDS)[number]) => (values[k] ?? '').trim() || '0';
  const p = itemAmounts({
    total_hours: n('total_hours'), hourly_rate: n('hourly_rate'),
    fixed_amount: values.line_category === 'OTHER' ? n('fixed_amount') : '0',
    overhead_pct: n('overhead_pct'), contingency_pct: contingencyPct, tax_rate_pct: n('tax_rate_pct'),
  });
  const tile = (label: string, value: string, strong = false) => (
    <div className={strong ? 'rounded-md bg-accent px-3 py-2' : 'rounded-md bg-surface px-3 py-2'}>
      <dt className={strong ? 'text-xs font-medium text-ink' : 'text-xs text-muted'}>{label}</dt>
      <dd className={strong ? 'mt-0.5 text-lg font-semibold tabular text-ink' : 'mt-0.5 text-base font-semibold tabular'}>{value}</dd>
    </div>
  );
  return (
    <dl className="grid grid-cols-2 gap-2 rounded-lg border border-accent/40 bg-accent-soft p-2 sm:col-span-3 sm:grid-cols-5" aria-live="polite">
      {tile('Effort', `${p.effortHours.toString()} h`)}
      {tile('Direct cost', fmtMoney(p.direct.toString(), currency))}
      {tile('Cost (with overhead)', fmtMoney(p.cost.toString(), currency))}
      {tile('Tax', fmtMoney(p.tax.toString(), currency))}
      {tile('Total amount', fmtMoney(p.total.toString(), currency), true)}
    </dl>
  );
}
