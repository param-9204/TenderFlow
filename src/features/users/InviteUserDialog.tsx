import * as React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { invokeFunction } from '@/lib/supabase';
import { cn, errorMessage } from '@/lib/utils';
import { zEmail, zName } from '@/lib/validation';
import type { UserRole } from '@/types/core';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form-controls';
import { Dialog } from '@/components/ui/layout';
import { useInvalidateAccess } from './api';
import { TenderPicker } from './TenderPicker';

const inviteSchema = z.object({
  email: zEmail(),
  full_name: zName(),
});

export function InviteUserDialog({ onClose }: { onClose: () => void }) {
  const invalidateAccess = useInvalidateAccess();
  const [role, setRole] = React.useState<UserRole>('MEMBER');
  const [tenderIds, setTenderIds] = React.useState<string[]>([]);
  const form = useForm<z.infer<typeof inviteSchema>>({ resolver: zodResolver(inviteSchema), defaultValues: { email: '', full_name: '' } });
  const isAdmin = role === 'ADMIN';

  const submit = form.handleSubmit(async (v) => {
    if (!isAdmin && tenderIds.length === 0) {
      form.setError('root', { message: 'Choose at least one tender this user can access, or invite them as an admin.' });
      return;
    }
    try {
      await invokeFunction('invite-user', {
        ...v,
        role,
        is_admin: isAdmin,
        tender_ids: isAdmin ? [] : tenderIds,
        redirect_to: `${window.location.origin}/change-password`,
      });
      toast.success('Invitation sent');
      await invalidateAccess();
      onClose();
    } catch (e) {
      // Shown inside the dialog so the form stays filled in.
      form.setError('root', { message: errorMessage(e) });
    }
  });

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Invite user"
      description="They get an email to set a password."
      wide
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={form.formState.isSubmitting} onClick={submit}>Send invite</Button></>}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-4">
          <Field label="Full name" required htmlFor="inv-name" error={form.formState.errors.full_name?.message}>
            <Input id="inv-name" aria-invalid={!!form.formState.errors.full_name} {...form.register('full_name')} />
          </Field>
          <Field label="Email" required htmlFor="inv-email" error={form.formState.errors.email?.message}>
            <Input id="inv-email" type="email" aria-invalid={!!form.formState.errors.email} {...form.register('email')} />
          </Field>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-[13px] font-medium">Access</legend>
            <AccessOption checked={role === 'MEMBER'} onSelect={() => setRole('MEMBER')} title="Member" text="Sees only the tenders you choose, and only their documents. Cannot change anything." />
            <AccessOption checked={role === 'EDITOR'} onSelect={() => setRole('EDITOR')} title="Editor" text="Full access to only the tenders you choose, including deleting items and files. Cannot delete the tender itself." />
            <AccessOption checked={role === 'ADMIN'} onSelect={() => setRole('ADMIN')} title="Admin" text="Creates and runs every tender, invites users, changes settings." />
          </fieldset>
        </div>
        <div>
          <p className="mb-1.5 text-[13px] font-medium">
            {role === 'EDITOR' ? 'Tenders this editor can edit' : 'Tenders this member can see'}
            {!isAdmin && <span className="text-danger-ink"> *</span>}
          </p>
          {isAdmin ? <p className="rounded-md bg-sunken p-3 text-[13px] text-muted">Admins see every tender.</p> : <TenderPicker value={tenderIds} onChange={setTenderIds} />}
        </div>
      </div>
      {form.formState.errors.root && <p role="alert" className="mt-4 rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger-ink">{form.formState.errors.root.message}</p>}
    </Dialog>
  );
}

function AccessOption({ checked, onSelect, title, text }: { checked: boolean; onSelect: () => void; title: string; text: string }) {
  return (
    <label className={cn('flex cursor-pointer gap-3 rounded-md border p-3', checked ? 'border-ink bg-bg' : 'border-border-strong hover:border-faint')}>
      <input type="radio" name="access" className="mt-1 accent-[#161616]" checked={checked} onChange={onSelect} />
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted">{text}</span>
      </span>
    </label>
  );
}
