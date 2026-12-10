import * as React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { UnsavedChangesGuard } from '@/components/ui/confirm';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { supabase, rpc } from '@/lib/supabase';
import { isoToLocalInput, localInputToIso } from '@/lib/dates';
import { humanize } from '@/lib/status';
import { errorMessage } from '@/lib/utils';
import { MAX_LEN, isTimeZone, zMoney, zOptionalEmail, zText } from '@/lib/validation';
import { useAuth } from '@/app/auth';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, FormSelect, Input, MultiSelect, Textarea } from '@/components/ui/form-controls';
import { Card, CardBody, CardHeader } from '@/components/ui/layout';
import { FormDatePicker, FormDateTimePicker } from '@/components/ui/date-picker';
import { ErrorState, LoadingState, PageHeader } from '@/components/common';
import { CATEGORIES, PRIORITIES, categoryLabel, SOURCES, type Tender } from '@/types/tender';
import { useProfiles } from '@/features/users/api';
import { PendingTenderFiles, TenderDocumentsManager, uploadTenderDocuments } from '@/features/documents/TenderDocuments';
import { useInvalidateTender, useTender } from './api';

// Money stays a decimal string (numeric(18,2) in the database); never parsed to a float here.
const optionalNumber = zMoney({ allowEmpty: true }).optional();
const short = zText(MAX_LEN.name).optional();

/**
 * Nothing is required: a tender can be registered with whatever is known and completed later. A blank title becomes
 * "Untitled tender" and blank timezone / currency fall back to the organization defaults (both in the database).
 * Format checks stay, so what is entered is valid (links, emails, amounts).
 */
const schema = z.object({
  title: zText(MAX_LEN.title),
  buyer_name: zText(MAX_LEN.title),
  buyer_department: short,
  buyer_reference: short,
  categories: z.array(z.enum(CATEGORIES)).max(CATEGORIES.length),
  third_party_collaboration: z.enum(['YES', 'NO']),
  third_party_name: zText(MAX_LEN.title).optional(),
  source_type: z.enum(SOURCES),
  portal_name: short,
  portal_url: zText(MAX_LEN.url).optional().refine((v) => !v || /^https?:\/\/\S+$/i.test(v), 'Must start with http:// or https://'),
  state: short,
  city: short,
  location: zText(MAX_LEN.title).optional(),
  publication_date: z.string().optional(),
  submission_deadline_at: z.string().optional(),
  bid_opening_at: z.string().optional(),
  timezone: z.string().trim().refine((v) => v === '' || isTimeZone(v), 'Use an IANA name, e.g. Asia/Kolkata'),
  currency: z.string().trim().toUpperCase().refine((v) => v === '' || /^[A-Z]{3}$/.test(v), 'Three-letter ISO code, e.g. INR'),
  estimated_value: optionalNumber,
  emd_amount: optionalNumber,
  tender_fee: optionalNumber,
  bid_validity_days: z.string().trim().optional().refine((v) => !v || /^\d{1,4}$/.test(v), 'Whole number of days'),
  completion_period: short,
  contact_name: short,
  contact_email: zOptionalEmail(),
  contact_phone: zText(40).optional(),
  manager_id: z.string().optional(),
  priority: z.enum(PRIORITIES),
  description: zText(MAX_LEN.longText).optional(),
  notes: zText().optional(),
  is_demo: z.boolean().optional(),
});
type FormValues = z.infer<typeof schema>;

const DATETIME_FIELDS = ['submission_deadline_at', 'bid_opening_at'] as const;

function toForm(t: Tender): FormValues {
  const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
  return {
    title: t.title, buyer_name: s(t.buyer_name), buyer_department: s(t.buyer_department), buyer_reference: s(t.buyer_reference),
    categories: t.categories?.length ? t.categories : [t.category],
    third_party_collaboration: t.third_party_collaboration ? 'YES' : 'NO', third_party_name: s(t.third_party_name), source_type: t.source_type, portal_name: s(t.portal_name), portal_url: s(t.portal_url),
    state: s(t.state), city: s(t.city), location: s(t.location), publication_date: s(t.publication_date),
    submission_deadline_at: isoToLocalInput(t.submission_deadline_at, t.timezone),
    bid_opening_at: isoToLocalInput(t.bid_opening_at, t.timezone),
    timezone: t.timezone, currency: t.currency, estimated_value: s(t.estimated_value), emd_amount: s(t.emd_amount),
    tender_fee: s(t.tender_fee),
    bid_validity_days: s(t.bid_validity_days), completion_period: s(t.completion_period), contact_name: s(t.contact_name),
    contact_email: s(t.contact_email), contact_phone: s(t.contact_phone), manager_id: s(t.manager_id), priority: t.priority,
    description: s(t.description), notes: s(t.notes), is_demo: t.is_demo,
  };
}

function toPayload(v: FormValues, includeDeadlines: boolean, tz: string) {
  const nul = (x: string | undefined) => (x === undefined || x.trim() === '' ? null : x.trim());
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v)) out[k] = typeof val === 'string' ? nul(val) : val;
  for (const f of DATETIME_FIELDS) {
    if (includeDeadlines) out[f] = v[f] ? localInputToIso(v[f]!, tz) : null;
    else delete out[f];
  }
  // Blank keeps the stored value (edit) or the organization default (create); both columns are required in the database.
  if (!out.timezone) delete out.timezone;
  if (!out.currency) delete out.currency;
  out.bid_validity_days = v.bid_validity_days ? Number(v.bid_validity_days) : null;
  // Nothing ticked: the database records Other.
  out.categories = v.categories.length ? v.categories : ['OTHER'];
  out.third_party_collaboration = v.third_party_collaboration === 'YES';
  // The name only applies with a third party; the database also clears it when collaboration is no.
  if (!out.third_party_collaboration) out.third_party_name = null;
  return out;
}

export function TenderFormPage() {
  const { id } = useParams();
  const isNew = !id;
  const tender = useTender(id);
  if (!isNew && tender.isLoading) return <LoadingState />;
  if (!isNew && tender.error) return <ErrorState error={tender.error} onRetry={() => tender.refetch()} />;
  return <TenderForm key={id ?? 'new'} tender={tender.data} />;
}

function TenderForm({ tender }: { tender?: Tender }) {
  const { organization } = useAuth();
  const profiles = useProfiles({ activeOnly: true });
  const navigate = useNavigate();
  const invalidate = useInvalidateTender();
  const [duplicates, setDuplicates] = React.useState<{ id: string; internal_number: string; title: string }[]>([]);
  const deadlinesLocked = !!tender && tender.overall_status !== 'DRAFT';
  const [files, setFiles] = React.useState<File[]>([]);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: tender
      ? toForm(tender)
      : { categories: [], third_party_collaboration: 'NO', source_type: 'GOV_PORTAL', priority: 'MEDIUM', timezone: organization?.timezone ?? 'Asia/Kolkata', currency: organization?.default_currency ?? 'INR' },
  });
  const { register, formState: { errors, isDirty, isSubmitting } } = form;
  const watchedTz = useWatch({ control: form.control, name: 'timezone' });
  const hasThirdParty = useWatch({ control: form.control, name: 'third_party_collaboration' }) === 'YES';
  const fallbackTz = tender?.timezone ?? organization?.timezone ?? 'Asia/Kolkata';
  const timezone = watchedTz?.trim() || fallbackTz;

  async function checkDuplicates(ref: string) {
    if (!ref.trim()) return setDuplicates([]);
    const rows = await rpc<{ id: string; internal_number: string; title: string }[]>('find_duplicate_tenders', {
      p_buyer_reference: ref, p_exclude: tender?.id ?? null,
    }).catch(() => []);
    setDuplicates(rows);
  }

  const onSubmit = form.handleSubmit(async (v) => {
    try {
      if (!tender) {
        const newId = await rpc<string>('create_tender', { p: toPayload(v, true, timezone) });
        form.reset(v);
        if (files.length) {
          const r = await uploadTenderDocuments(newId, files);
          if (r.failed.length) {
            toast.error(`Tender created. ${r.failed.length} file(s) did not upload: ${r.failed.map((f) => f.name).join(', ')}. Add them from Edit details.`);
          } else {
            toast.success(`Tender created with ${r.uploaded} document(s)`);
          }
        } else {
          toast.success('Tender created');
        }
        navigate(`/tenders/${newId}`, { replace: true });
      } else {
        const payload = toPayload(v, !deadlinesLocked, timezone);
        delete payload.is_demo;
        const { error } = await supabase.from('tenders').update(payload).eq('id', tender.id);
        if (error) throw error;
        form.reset(v);
        await invalidate(tender.id);
        toast.success('Tender saved');
        navigate(`/tenders/${tender.id}`);
      }
    } catch (e) {
      toast.error(errorMessage(e));
    }
  });

  const dt = (name: (typeof DATETIME_FIELDS)[number], label: string) => (
    <Field label={label} htmlFor={name} hint={deadlinesLocked ? 'Change via "Change deadline" on the tender' : `In ${timezone}`} error={errors[name]?.message}>
      <FormDateTimePicker id={name} control={form.control} name={name} disabled={deadlinesLocked} aria-invalid={!!errors[name]} />
    </Field>
  );
  const dateField = (name: 'publication_date', label: string) => (
    <Field label={label} htmlFor={name} error={errors[name]?.message}>
      <FormDatePicker id={name} control={form.control} name={name} aria-invalid={!!errors[name]} />
    </Field>
  );
  const txt = (name: keyof FormValues, label: string, type = 'text', hint?: string) => (
    <Field label={label} htmlFor={name} hint={hint} error={errors[name]?.message as string | undefined}>
      <Input id={name} type={type} aria-invalid={!!errors[name]} {...register(name)} />
    </Field>
  );

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <UnsavedChangesGuard when={isDirty && !isSubmitting} />
      <PageHeader
        title={tender ? `Edit ${tender.internal_number}` : 'New tender'}
        actions={
          <>
            <Button type="button" variant="outline" onClick={() => navigate(-1)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>{tender ? 'Save' : 'Create tender'}</Button>
          </>
        }
      />
      {/* First, so the documents received with the tender are attached before the details are typed in. */}
      <Card>
        <CardHeader
          title="Tender documents"
          description={tender ? 'Documents received with the tender. They show at the top of the tender page.' : 'Uploaded when you create the tender. They show at the top of the tender page.'}
        />
        <CardBody>
          {tender ? <TenderDocumentsManager tender={tender} /> : <PendingTenderFiles files={files} onChange={setFiles} />}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Tender" />
        <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2 lg:col-span-3">{txt('title', 'Title / work name')}</div>
          <Field
            label="Description"
            htmlFor="description"
            className="sm:col-span-2 lg:col-span-3"
            hint="Full overview: scope, modules, technology, integrations, timelines and anything else the team should know."
            error={errors.description?.message}
          >
            <Textarea id="description" rows={8} maxLength={MAX_LEN.longText} aria-invalid={!!errors.description} {...register('description')} />
          </Field>
          {txt('buyer_name', 'Buyer / organization')}
          {txt('buyer_department', 'Department')}
          <Field label="Buyer reference" htmlFor="buyer_reference" hint="Checked for duplicates" error={errors.buyer_reference?.message}>
            <Input id="buyer_reference" aria-invalid={!!errors.buyer_reference} {...register('buyer_reference', { onBlur: (e) => checkDuplicates(e.target.value) })} />
          </Field>
          {duplicates.length > 0 && (
            <div role="alert" className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm sm:col-span-2 lg:col-span-3">
              Possible duplicate: {duplicates.map((d) => `${d.internal_number} — ${d.title}`).join('; ')}
            </div>
          )}
          <Field label="Category" htmlFor="categories" hint="Select all that apply" error={errors.categories?.message}>
            <Controller
              control={form.control}
              name="categories"
              render={({ field }) => (
                <MultiSelect
                  ref={field.ref}
                  id="categories"
                  value={field.value ?? []}
                  onValueChange={field.onChange}
                  onBlur={field.onBlur}
                  placeholder="Select categories"
                  aria-invalid={!!errors.categories}
                  options={CATEGORIES.map((c) => ({ value: c, label: categoryLabel(c) }))}
                />
              )}
            />
          </Field>
          <Field label="Source" htmlFor="source_type">
            <FormSelect id="source_type" control={form.control} name="source_type" options={SOURCES.map((c) => ({ value: c, label: humanize(c) }))} />
          </Field>
          {txt('portal_name', 'Portal name')}
          {txt('portal_url', 'Portal / source URL')}
          <Field label="Priority" htmlFor="priority">
            <FormSelect id="priority" control={form.control} name="priority" options={PRIORITIES.map((c) => ({ value: c, label: humanize(c) }))} />
          </Field>
          <Field label="Tender manager" htmlFor="manager_id">
            <FormSelect
              id="manager_id"
              control={form.control}
              name="manager_id"
              options={[{ value: '', label: 'Unassigned' }, ...(profiles.data ?? []).map((p) => ({ value: p.id, label: p.full_name || p.email }))]}
            />
          </Field>
          <Field label="Third-party collaboration" htmlFor="third_party_collaboration" hint="Shown on the dashboard when yes">
            <FormSelect
              id="third_party_collaboration"
              control={form.control}
              name="third_party_collaboration"
              options={[{ value: 'NO', label: 'No' }, { value: 'YES', label: 'Yes' }]}
            />
          </Field>
          {hasThirdParty && (
            <Field label="Third-party name" htmlFor="third_party_name" hint="Company you are bidding with" error={errors.third_party_name?.message}>
              <Input id="third_party_name" maxLength={MAX_LEN.title} placeholder="e.g. Acme Systems Pvt Ltd" aria-invalid={!!errors.third_party_name} {...register('third_party_name')} />
            </Field>
          )}
          {txt('state', 'State')}
          {txt('city', 'City')}
          {txt('location', 'Work location')}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Dates and deadlines" description="Stored in UTC; entered and shown in the tender timezone." />
        <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {txt('timezone', 'Tender timezone', 'text', `Blank uses ${fallbackTz}`)}
          {dateField('publication_date', 'Publication date')}
          {dt('submission_deadline_at', 'Bid submission deadline')}
          {dt('bid_opening_at', 'Bid opening')}
          {txt('bid_validity_days', 'Bid validity (days)')}
          {txt('completion_period', 'Completion / delivery period')}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Financial" />
        <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {txt('currency', 'Currency (ISO code)', 'text', tender ? undefined : `Blank uses ${organization?.default_currency ?? 'INR'}`)}
          {txt('estimated_value', 'Estimated tender value')}
          {txt('emd_amount', 'EMD / bid security amount')}
          {txt('tender_fee', 'Tender / document fee')}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Contact and notes" />
        <CardBody className="grid gap-4 sm:grid-cols-3">
          {txt('contact_name', 'Contact name')}
          {txt('contact_email', 'Contact email', 'email')}
          {txt('contact_phone', 'Contact phone')}
          <Field label="Notes and source reference" htmlFor="notes" className="sm:col-span-3" error={errors.notes?.message}>
            <Textarea id="notes" aria-invalid={!!errors.notes} {...register('notes')} />
          </Field>
          {!tender && (
            <Controller
              control={form.control}
              name="is_demo"
              render={({ field }) => (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={!!field.value} onCheckedChange={(c) => field.onChange(c === true)} /> Mark as demo data
                </label>
              )}
            />
          )}
        </CardBody>
      </Card>
    </form>
  );
}
