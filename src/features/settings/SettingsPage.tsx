import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAuth } from '@/app/auth';
import { supabase, unwrap } from '@/lib/supabase';
import { useAction } from '@/lib/useAction';
import { isTimeZone, zName } from '@/lib/validation';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form-controls';
import { Card, CardBody, CardHeader } from '@/components/ui/layout';
import { PageHeader } from '@/components/common';
import type { Organization } from '@/types/core';

const settingsSchema = z.object({
  name: zName(),
  timezone: z.string().trim().min(1, 'Required').refine(isTimeZone, 'Use an IANA name, e.g. Asia/Kolkata'),
  default_currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Three-letter ISO code, e.g. INR'),
  tender_number_prefix: z.string().trim().min(1, 'Required').max(20, 'Up to 20 characters').regex(/^[A-Za-z0-9-]+$/, 'Letters, numbers and hyphens only'),
});
type SettingsValues = z.infer<typeof settingsSchema>;

export function SettingsPage() {
  const { organization } = useAuth();
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="Settings" description="Organization details used across every tender." />
      {organization && <OrganizationForm key={JSON.stringify(organization)} organization={organization} />}
    </div>
  );
}

function OrganizationForm({ organization }: { organization: Organization }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const editable = can('settings', 'update');
  const form = useForm<SettingsValues>({
    resolver: zodResolver(settingsSchema),
    defaultValues: {
      name: organization.name, timezone: organization.timezone, default_currency: organization.default_currency,
      tender_number_prefix: organization.tender_number_prefix,
    },
  });
  const { errors } = form.formState;

  const save = useAction((v: SettingsValues) => unwrap(supabase.from('organizations').update(v).eq('id', organization.id)), {
    success: 'Settings saved',
    onSuccess: () => qc.invalidateQueries({ queryKey: ['me', 'org'] }),
  });

  return (
    <Card>
      <CardHeader title="Organization" actions={editable && <Button size="sm" loading={save.isPending} onClick={form.handleSubmit((v) => save.mutate(v))}>Save</Button>} />
      <CardBody className="grid gap-5 sm:grid-cols-2">
        <Field label="Name" required htmlFor="o-name" error={errors.name?.message}>
          <Input id="o-name" disabled={!editable} aria-invalid={!!errors.name} {...form.register('name')} />
        </Field>
        <Field label="Default timezone" required htmlFor="o-tz" hint="IANA name, e.g. Asia/Kolkata" error={errors.timezone?.message}>
          <Input id="o-tz" disabled={!editable} aria-invalid={!!errors.timezone} {...form.register('timezone')} />
        </Field>
        <Field label="Default currency" required htmlFor="o-cur" hint="ISO code, e.g. INR" error={errors.default_currency?.message}>
          <Input id="o-cur" maxLength={3} disabled={!editable} aria-invalid={!!errors.default_currency} {...form.register('default_currency')} />
        </Field>
        <Field label="Tender number prefix" required htmlFor="o-pre" hint="Numbers look like PREFIX-YYYY-NNNN" error={errors.tender_number_prefix?.message}>
          <Input id="o-pre" disabled={!editable} aria-invalid={!!errors.tender_number_prefix} {...form.register('tender_number_prefix')} />
        </Field>
      </CardBody>
    </Card>
  );
}
