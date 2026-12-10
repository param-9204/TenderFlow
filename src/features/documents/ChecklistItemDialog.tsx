import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAuth } from '@/app/auth';
import { effectiveUserRole } from '@/lib/permissions';
import { useAction } from '@/lib/useAction';
import { MAX_LEN, zName, zText } from '@/lib/validation';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, FormSelect, Input, Textarea } from '@/components/ui/form-controls';
import { FormDatePicker } from '@/components/ui/date-picker';
import { Dialog } from '@/components/ui/layout';
import { useConfirm } from '@/components/ui/confirm';
import { useProfiles } from '@/features/users/api';
import { CHECKLIST_DONE, deleteChecklistItem, docCategoryLabel, docCategoryOptions, saveChecklistItem, type ChecklistItem } from './api';

const itemSchema = z.object({
  title: zName(MAX_LEN.title),
  description: zText(),
  category: z.string().min(1),
  clause_ref: zText(MAX_LEN.name),
  owner_id: z.string(),
  due_date: z.string(),
  expiry_date: z.string(),
  is_mandatory: z.boolean(),
  signature_required: z.boolean(),
  notarization_required: z.boolean(),
  original_required: z.boolean(),
});
type ItemValues = z.infer<typeof itemSchema>;

type Flag = 'is_mandatory' | 'signature_required' | 'notarization_required' | 'original_required';

/** Add, view or edit one checklist item. */
export function ChecklistItemDialog({ tenderId, value: v, editable, onClose, onSaved }: {
  tenderId: string;
  value: Partial<ChecklistItem>;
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
      title: v.title ?? '', description: v.description ?? '', category: v.category ?? 'OTHER', clause_ref: v.clause_ref ?? '',
      owner_id: v.owner_id ?? '', due_date: v.due_date ?? '', expiry_date: v.expiry_date ?? '', is_mandatory: !!v.is_mandatory,
      signature_required: !!v.signature_required, notarization_required: !!v.notarization_required, original_required: !!v.original_required,
    },
  });
  const { errors } = form.formState;
  const done = async () => {
    await onSaved();
    onClose();
  };

  const save = useAction((f: ItemValues) => {
    const payload: Record<string, unknown> = {
      title: f.title, description: f.description || null, category: f.category, clause_ref: f.clause_ref || null,
      owner_id: f.owner_id || null, due_date: f.due_date || null, expiry_date: f.expiry_date || null,
      signature_required: f.signature_required, notarization_required: f.notarization_required, original_required: f.original_required,
    };
    // Mandatory is set when the item is created; changing it later would move the goalposts for final review.
    if (!v.id) payload.is_mandatory = f.is_mandatory;
    return saveChecklistItem(tenderId, v.id, payload);
  }, { success: 'Checklist item saved', onSuccess: done });

  const remove = useAction((id: string) => deleteChecklistItem(id), { success: 'Checklist item deleted', onSuccess: done });

  async function askRemove() {
    if (!v.id || !(await confirm({ title: 'Delete checklist item?', description: `“${v.title}” will be removed from this tender's checklist.`, confirmLabel: 'Delete', tone: 'danger' }))) return;
    remove.mutate(v.id);
  }

  const flag = (name: Flag, label: string, disabled = !editable) => (
    <Controller
      control={form.control}
      name={name}
      render={({ field }) => (
        <label className="flex items-center gap-2 text-sm"><Checkbox disabled={disabled} checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} />{label}</label>
      )}
    />
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={v.id ? (editable ? 'Edit checklist item' : 'Checklist item') : 'Add checklist item'} wide
      footer={<>
        {v.id && editable && can('checklist', 'delete') && !CHECKLIST_DONE.includes(v.status ?? '') && (
          <Button variant="ghost" className="mr-auto text-danger-ink hover:bg-danger-soft" loading={remove.isPending} onClick={askRemove}>Delete</Button>
        )}
        <Button variant="outline" onClick={onClose}>{editable ? 'Cancel' : 'Close'}</Button>
        {editable && <Button loading={save.isPending} onClick={form.handleSubmit((f) => save.mutate(f))}>Save</Button>}
      </>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="What is needed" required htmlFor="ci-title" className="sm:col-span-2" error={errors.title?.message}>
          <Input id="ci-title" placeholder="e.g. GST registration certificate" disabled={!editable} aria-invalid={!!errors.title} {...form.register('title')} />
        </Field>
        <Field label="Notes for whoever prepares it" htmlFor="ci-desc" className="sm:col-span-2" error={errors.description?.message}>
          <Textarea id="ci-desc" disabled={!editable} aria-invalid={!!errors.description} {...form.register('description')} />
        </Field>
        <Field label="Category" htmlFor="ci-cat">
          <FormSelect id="ci-cat" disabled={!editable} control={form.control} name="category" options={docCategoryOptions(v.category).map((c) => ({ value: c, label: docCategoryLabel(c) }))} />
        </Field>
        <Field label="Tender clause or page" htmlFor="ci-clause" error={errors.clause_ref?.message}>
          <Input id="ci-clause" disabled={!editable} aria-invalid={!!errors.clause_ref} {...form.register('clause_ref')} />
        </Field>
        <Field label="Owner" htmlFor="ci-owner">
          <FormSelect
            id="ci-owner"
            disabled={!editable}
            control={form.control}
            name="owner_id"
            options={[
              { value: '', label: 'No owner' },
              ...(profiles.data ?? []).filter((p) => p.is_admin || effectiveUserRole(p) === 'EDITOR').map((p) => ({ value: p.id, label: p.full_name || p.email })),
            ]}
          />
        </Field>
        <Field label="Due date" htmlFor="ci-due"><FormDatePicker id="ci-due" control={form.control} name="due_date" disabled={!editable} /></Field>
        <Field label="Document expiry date" htmlFor="ci-exp" hint="An expired document cannot be accepted">
          <FormDatePicker id="ci-exp" control={form.control} name="expiry_date" disabled={!editable} />
        </Field>
        <div className="flex flex-wrap items-end gap-x-5 gap-y-2 pb-1">
          {!v.id && flag('is_mandatory', 'Mandatory', false)}
          {flag('signature_required', 'Signature')}
          {flag('notarization_required', 'Notarised')}
          {flag('original_required', 'Original')}
        </div>
        {v.review_comments && <p className="rounded-md bg-sunken px-3 py-2 text-[13px] sm:col-span-2">Review: {v.review_comments}</p>}
      </div>
    </Dialog>
  );
}
