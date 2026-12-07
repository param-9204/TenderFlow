import * as React from 'react';
import { Controller, useForm, useWatch, type Control } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { fmtMoney } from '@/lib/money';
import { itemAmounts } from '@/lib/pricing';
import { useAction } from '@/lib/useAction';
import { MAX_LEN, isDecimal, zMoney, zOptionalHours, zPercent, zText } from '@/lib/validation';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/form-controls';
import { Card, CardHeader, Dialog } from '@/components/ui/layout';
import { EmptyState } from '@/components/common';
import { useConfirm } from '@/components/ui/confirm';
import { ROLES, deleteEstimateItem, roleLabel, saveEstimateItem, type EstimateItem, type EstimateVersion } from '../api';
import { ItemsGrid } from './ItemsGrid';

const MAX_DEVELOPERS = 500;
const DEFAULT_TAX_PCT = '18';

type PctKey = 'overhead_pct' | 'tax_rate_pct';
const PCT_FIELDS: [PctKey, string][] = [['overhead_pct', 'Overhead %'], ['tax_rate_pct', 'Tax rate %']];

const pct = zPercent({ allowEmpty: true });

/**
 * Nothing is required. Blank numbers save as 0 (developers as 1). Format checks stay so
 * the amounts are valid. The item number is assigned by the database; contingency, basis and scope are no longer captured
 * (values on older items are kept and still count in the cost).
 */
const itemSchema = z.object({
  title: zText(MAX_LEN.title),
  role: z.enum(ROLES, 'Choose a role'),
  total_hours: zOptionalHours(),
  developers: z.string().trim().refine(
    (v) => v === '' || (/^\d{1,6}$/.test(v) && Number(v) >= 1 && Number(v) <= MAX_DEVELOPERS),
    `Enter a whole number from 1 to ${MAX_DEVELOPERS}`,
  ),
  hourly_rate: zMoney({ allowEmpty: true }),
  overhead_pct: pct, tax_rate_pct: pct,
  notes: zText(),
});
type ItemValues = z.infer<typeof itemSchema>;

function toForm(i: Partial<EstimateItem>): ItemValues {
  const s = (v: string | number | null | undefined) => (v === null || v === undefined ? '' : String(v));
  return {
    title: s(i.title), role: (ROLES as readonly string[]).includes(i.role ?? '') ? i.role! : 'OTHER',
    total_hours: s(i.total_hours), developers: s(i.developers), hourly_rate: s(i.hourly_rate),
    overhead_pct: s(i.overhead_pct), tax_rate_pct: s(i.tax_rate_pct), notes: s(i.notes),
  };
}

/** Effort lines for one version, editable in place. Amounts are computed by the database; the dialog shows a preview. */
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

  return (
    <Card>
      <CardHeader
        title="Effort estimate"
        description="Cost per item = total hours × hourly rate, plus overhead. Developers split the hours, so they change the duration, not the cost."
        actions={editable && <Button size="sm" onClick={() => setEditing({ developers: 1, tax_rate_pct: DEFAULT_TAX_PCT, role: 'OTHER' })}>Add item</Button>}
      />
      {items.length === 0 ? <EmptyState title="No items yet" /> : (
        <ItemsGrid
          tenderId={tenderId}
          versionId={version.id}
          items={items}
          editable={editable}
          currency={currency}
          onSaved={onSaved}
          onEdit={setEditing}
          onDelete={askRemove}
          deleting={remove.isPending}
        />
      )}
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
    </Card>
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
  const save = useAction(
    (f: ItemValues) => {
      const zero = (v: string) => v || '0';
      const payload: Record<string, unknown> = {
        title: f.title || null, role: f.role,
        total_hours: zero(f.total_hours), developers: f.developers ? Number(f.developers) : 1,
        hourly_rate: zero(f.hourly_rate), notes: f.notes || null,
      };
      for (const [k] of PCT_FIELDS) payload[k] = zero(f[k]);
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

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={value.id ? 'Edit item' : 'New item'} wide
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={form.handleSubmit((f) => save.mutate(f))}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Title" htmlFor="bi-title" className="sm:col-span-3" error={errors.title?.message}>
          <Input id="bi-title" placeholder="e.g. User login and roles" maxLength={MAX_LEN.title} aria-invalid={!!errors.title} {...form.register('title')} />
        </Field>
        <Field label="Role" htmlFor="bi-role" error={errors.role?.message}>
          <Controller
            control={form.control}
            name="role"
            render={({ field }) => (
              <Select
                ref={field.ref}
                id="bi-role"
                name={field.name}
                aria-invalid={!!errors.role}
                value={field.value}
                onBlur={field.onBlur}
                onValueChange={field.onChange}
                options={ROLES.map((r) => ({ value: r, label: roleLabel(r) }))}
              />
            )}
          />
        </Field>
        <Field label="Total hours" htmlFor="bi-hours" hint="All developers together" error={errors.total_hours?.message}>
          <Input id="bi-hours" inputMode="decimal" placeholder="0" aria-invalid={!!errors.total_hours} {...form.register('total_hours')} />
        </Field>
        <Field label="No. of developers" htmlFor="bi-devs" error={errors.developers?.message}>
          <Input id="bi-devs" inputMode="numeric" placeholder="1" aria-invalid={!!errors.developers} {...form.register('developers')} />
        </Field>
        <Field label={`Hourly rate (${currency})`} htmlFor="bi-rate" error={errors.hourly_rate?.message}>
          <Input id="bi-rate" inputMode="decimal" aria-invalid={!!errors.hourly_rate} {...form.register('hourly_rate')} />
        </Field>
        {PCT_FIELDS.map(([k, label]) => (
          <Field key={k} label={label} htmlFor={`bi-${k}`} error={errors[k]?.message}>
            <Input id={`bi-${k}`} inputMode="decimal" placeholder="0" aria-invalid={!!errors[k]} {...form.register(k)} />
          </Field>
        ))}
        <Preview control={form.control} currency={currency} contingencyPct={value.contingency_pct ?? '0'} />
        <Field label="Notes" htmlFor="bi-notes" className="sm:col-span-3" error={errors.notes?.message}>
          <Textarea id="bi-notes" aria-invalid={!!errors.notes} {...form.register('notes')} />
        </Field>
      </div>
    </Dialog>
  );
}

const DECIMAL_FIELDS = ['total_hours', 'hourly_rate', ...PCT_FIELDS.map(([k]) => k)] as const;

/** Live amounts while typing. Shown only when every number is valid, so Decimal never sees bad input. */
function Preview({ control, currency, contingencyPct }: { control: Control<ItemValues>; currency: string; contingencyPct: string }) {
  const values = useWatch({ control });
  const devs = (values.developers ?? '').trim() || '1';
  const valid = /^\d{1,6}$/.test(devs) && DECIMAL_FIELDS.every((k) => {
    const v = (values[k] ?? '').trim();
    return v === '' || isDecimal(v);
  });
  if (!valid) {
    return <p className="rounded-md border border-dashed border-border-strong px-4 py-3 text-sm text-muted sm:col-span-3">Enter valid numbers to see the amounts.</p>;
  }
  const n = (k: (typeof DECIMAL_FIELDS)[number]) => (values[k] ?? '').trim() || '0';
  const p = itemAmounts({
    total_hours: n('total_hours'), developers: devs, hourly_rate: n('hourly_rate'),
    overhead_pct: n('overhead_pct'), contingency_pct: contingencyPct, tax_rate_pct: n('tax_rate_pct'),
  });
  const tile = (label: string, value: string, strong = false) => (
    <div className={strong ? 'rounded-md bg-accent px-3 py-2' : 'rounded-md bg-surface px-3 py-2'}>
      <dt className={strong ? 'text-xs font-medium text-ink' : 'text-xs text-muted'}>{label}</dt>
      <dd className={strong ? 'mt-0.5 text-lg font-semibold tabular text-ink' : 'mt-0.5 text-base font-semibold tabular'}>{value}</dd>
    </div>
  );
  return (
    <dl className="grid grid-cols-2 gap-2 rounded-lg border border-accent/40 bg-accent-soft p-2 sm:col-span-3 sm:grid-cols-4" aria-live="polite">
      {tile('Effort', `${p.effortHours.toString()} h`)}
      {tile('Direct cost', fmtMoney(p.direct.toString(), currency))}
      {tile('Cost (with overhead)', fmtMoney(p.cost.toString(), currency), true)}
      {tile('Duration', `${p.durationDays.toFixed(1)} days`)}
    </dl>
  );
}
