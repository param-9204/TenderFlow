import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAuth } from '@/app/auth';
import { effectiveUserRole } from '@/lib/permissions';
import { statusLabel } from '@/lib/status';
import { useAction } from '@/lib/useAction';
import { MAX_LEN, zName, zText } from '@/lib/validation';
import { Button } from '@/components/ui/button';
import { Field, FormSelect, Input, Textarea } from '@/components/ui/form-controls';
import { FormDatePicker } from '@/components/ui/date-picker';
import { Dialog } from '@/components/ui/layout';
import { useConfirm } from '@/components/ui/confirm';
import { useProfiles } from '@/features/users/api';
import {
  PENALTY_TERM_KINDS,
  PENALTY_TERM_SEVERITIES,
  PENALTY_TERM_STATUSES,
  deletePenaltyTerm,
  penaltyKindLabel,
  savePenaltyTerm,
  type PenaltyTermItem,
} from './api';

const itemSchema = z.object({
  kind: z.enum(PENALTY_TERM_KINDS),
  title: zName(MAX_LEN.title),
  description: zText(),
  clause_ref: zText(MAX_LEN.name),
  penalty_amount: zText(MAX_LEN.name),
  severity: z.enum(PENALTY_TERM_SEVERITIES),
  status: z.enum(PENALTY_TERM_STATUSES),
  owner_id: z.string(),
  due_date: z.string(),
});
type ItemValues = z.infer<typeof itemSchema>;

/** Add, view or edit one penalty or terms & conditions item. */
export function PenaltyTermDialog({ tenderId, value: v, editable, onClose, onSaved }: {
  tenderId: string;
  value: Partial<PenaltyTermItem>;
  editable: boolean;
  onClose: () => void;
  onSaved: () => unknown;
}) {
  const { can } = useAuth();
  const confirm = useConfirm();
  const profiles = useProfiles({ activeOnly: true });
  const form = useForm<ItemValues>({
    resolver: zodResolver(itemSchema),
    defaultValues: {
      kind: v.kind ?? 'PENALTY',
      title: v.title ?? '',
      description: v.description ?? '',
      clause_ref: v.clause_ref ?? '',
      penalty_amount: v.penalty_amount ?? '',
      severity: v.severity ?? 'MEDIUM',
      status: v.status ?? 'OPEN',
      owner_id: v.owner_id ?? '',
      due_date: v.due_date ?? '',
    },
  });
  const { errors } = form.formState;
  const done = async () => {
    await onSaved();
    onClose();
  };

  const save = useAction((f: ItemValues) => {
    const payload: Record<string, unknown> = {
      kind: f.kind,
      title: f.title,
      description: f.description || null,
      clause_ref: f.clause_ref || null,
      penalty_amount: f.penalty_amount || null,
      severity: f.severity,
      status: f.status,
      owner_id: f.owner_id || null,
      due_date: f.due_date || null,
    };
    return savePenaltyTerm(tenderId, v.id, payload);
  }, { success: 'Item saved', onSuccess: done });

  const remove = useAction((id: string) => deletePenaltyTerm(id), { success: 'Item deleted', onSuccess: done });

  async function askRemove() {
    if (!v.id || !(await confirm({
      title: 'Delete item?',
      description: `“${v.title}” will be removed from Penalty, terms & conditions.`,
      confirmLabel: 'Delete',
      tone: 'danger',
    }))) return;
    remove.mutate(v.id);
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={v.id ? (editable ? 'Edit penalty / term' : 'Penalty / term details') : 'Add penalty or term'}
      wide
      footer={
        <>
          {v.id && editable && can('documents', 'delete') && (
            <Button variant="ghost" className="mr-auto text-danger-ink hover:bg-danger-soft" loading={remove.isPending} onClick={askRemove}>
              Delete
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>{editable ? 'Cancel' : 'Close'}</Button>
          {editable && <Button loading={save.isPending} onClick={form.handleSubmit((f) => save.mutate(f))}>Save</Button>}
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Type" htmlFor="pt-kind">
          <FormSelect
            id="pt-kind"
            disabled={!editable}
            control={form.control}
            name="kind"
            options={PENALTY_TERM_KINDS.map((k) => ({ value: k, label: penaltyKindLabel(k) }))}
          />
        </Field>
        <Field label="Tender clause or page" htmlFor="pt-clause" error={errors.clause_ref?.message}>
          <Input id="pt-clause" placeholder="e.g. Section 5.4, p. 22" disabled={!editable} aria-invalid={!!errors.clause_ref} {...form.register('clause_ref')} />
        </Field>
        <Field label="Title" required htmlFor="pt-title" className="sm:col-span-2" error={errors.title?.message}>
          <Input id="pt-title" placeholder="e.g. Liquidated damages for delivery delay" disabled={!editable} aria-invalid={!!errors.title} {...form.register('title')} />
        </Field>
        <Field label="Details & conditions" htmlFor="pt-desc" className="sm:col-span-2" error={errors.description?.message}>
          <Textarea id="pt-desc" placeholder="Describe the penalty formula, SLA threshold, payment terms, or mitigation notes…" disabled={!editable} aria-invalid={!!errors.description} {...form.register('description')} />
        </Field>
        <Field label="Penalty / financial cap" htmlFor="pt-amount" error={errors.penalty_amount?.message}>
          <Input id="pt-amount" placeholder="e.g. 0.5% per week, max 10%" disabled={!editable} aria-invalid={!!errors.penalty_amount} {...form.register('penalty_amount')} />
        </Field>
        <Field label="Severity" htmlFor="pt-severity">
          <FormSelect
            id="pt-severity"
            disabled={!editable}
            control={form.control}
            name="severity"
            options={PENALTY_TERM_SEVERITIES.map((s) => ({ value: s, label: statusLabel(s) }))}
          />
        </Field>
        <Field label="Status" htmlFor="pt-status">
          <FormSelect
            id="pt-status"
            disabled={!editable}
            control={form.control}
            name="status"
            options={PENALTY_TERM_STATUSES.map((s) => ({ value: s, label: statusLabel(s) }))}
          />
        </Field>
        <Field label="Owner" htmlFor="pt-owner">
          <FormSelect
            id="pt-owner"
            disabled={!editable}
            control={form.control}
            name="owner_id"
            options={[
              { value: '', label: 'No owner' },
              ...(profiles.data ?? []).filter((p) => p.is_admin || effectiveUserRole(p) === 'EDITOR').map((p) => ({ value: p.id, label: p.full_name || p.email })),
            ]}
          />
        </Field>
        <Field label="Due date" htmlFor="pt-due">
          <FormDatePicker id="pt-due" control={form.control} name="due_date" disabled={!editable} />
        </Field>
      </div>
    </Dialog>
  );
}
