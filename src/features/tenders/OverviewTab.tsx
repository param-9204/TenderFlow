import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Archive, Building2, Trash2, CalendarClock, Flag, Globe, OctagonX, Pencil, Receipt, ShieldCheck, StickyNote, Timer, UserPlus, UserRound, Wallet,
} from 'lucide-react';
import { useAuth } from '@/app/auth';
import { rpc } from '@/lib/supabase';
import { effectiveUserRole } from '@/lib/permissions';
import { daysRemaining, deadlineLabel, fmtDate, fmtDateTime, localInputToIso } from '@/lib/dates';
import { fmtMoney } from '@/lib/money';
import { humanize } from '@/lib/status';
import { isFinal } from '@/lib/workflow';
import { cn } from '@/lib/utils';
import { useAction } from '@/lib/useAction';
import { MAX_LEN } from '@/lib/validation';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/form-controls';
import { Badge, Card, CardBody, CardHeader, Dialog, Table, Td, Th, type Tone } from '@/components/ui/layout';
import { DateTimePicker } from '@/components/ui/date-picker';
import { ReasonDialog } from '@/components/common';
import { useInvalidateAccess, useProfiles, useTeams, profileName } from '@/features/users/api';
import { categoriesLabel, type Tender } from '@/types/tender';
import type { TabProps } from './types';
import { tenderKeys, useAssignments, useDeadlineHistory, useInvalidateTender } from './api';

export function OverviewTab({ tender: t }: TabProps) {
  const { can, isAdmin } = useAuth();
  const profiles = useProfiles();
  const invalidate = useInvalidateTender();
  const [dialog, setDialog] = React.useState<'stop' | 'archive' | 'deadline' | 'assign' | 'delete' | null>(null);
  const canUpdate = can('tenders', 'update');

  async function run(fn: string, args: Record<string, unknown>, msg: string) {
    await rpc(fn, args);
    await invalidate(t.id);
    toast.success(msg);
  }

  return (
    <div className="space-y-5">
      {canUpdate && !t.archived_at && (
        <div className="flex flex-wrap gap-2">
          {t.overall_status === 'DRAFT' && <CompleteIntakeButton tenderId={t.id} />}
          <Button variant="outline" asChild><Link to={`/tenders/${t.id}/edit`}><Pencil className="h-4 w-4" /> Edit details</Link></Button>
          {t.overall_status !== 'DRAFT' && !isFinal(t.overall_status) && (
            <Button variant="outline" onClick={() => setDialog('deadline')}><CalendarClock className="h-4 w-4" /> Change deadline</Button>
          )}
          {isAdmin && <Button variant="outline" onClick={() => setDialog('assign')}><UserPlus className="h-4 w-4" /> People with access</Button>}
          {['DRAFT', 'SUBMITTED', 'STOPPED'].includes(t.overall_status) && can('tenders', 'delete') && (
            <Button variant="ghost" onClick={() => setDialog('archive')}><Archive className="h-4 w-4" /> Archive</Button>
          )}
          {!isFinal(t.overall_status) && (
            <Button variant="ghost" className="ml-auto text-danger-ink hover:bg-danger-soft" onClick={() => setDialog('stop')}>
              <OctagonX className="h-4 w-4" /> Stop tender
            </Button>
          )}
        </div>
      )}
      {isAdmin && can('tenders', 'delete') && (
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" className="text-danger-ink hover:bg-danger-soft" onClick={() => setDialog('delete')}>
            <Trash2 className="h-4 w-4" /> Delete tender
          </Button>
        </div>
      )}
      {!canUpdate && (
        <p className="rounded-md bg-sunken px-4 py-3 text-[13px] text-muted">
          You have view access to this tender. Open <Link className="font-medium text-ink underline decoration-accent decoration-2 underline-offset-4" to={`/tenders/${t.id}/documents`}>Documents & checklist</Link> to see what is prepared for submission.
        </p>
      )}

      {t.description && (
        <Card>
          <CardHeader title="Overview" />
          <CardBody>
            <p className="max-w-[80ch] text-sm leading-relaxed whitespace-pre-wrap break-words">{t.description}</p>
          </CardBody>
        </Card>
      )}

      <TenderDetailsCard t={t} owner={t.manager_id ? profileName(profiles.data, t.manager_id) : null} />

      {isAdmin && <AccessCard tenderId={t.id} />}
      <DeadlineHistoryCard tenderId={t.id} tz={t.timezone} />

      <ReasonDialog
        open={dialog === 'stop'}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Stop this tender"
        tone="danger"
        confirmLabel="Stop tender"
        description="Use when the company will not continue: not feasible, buyer cancelled, or not worth bidding. This cannot be undone."
        onConfirm={(r) => run('stop_tender', { p_tender_id: t.id, p_reason: r }, 'Tender stopped')}
      />
      <ReasonDialog open={dialog === 'archive'} onOpenChange={(o) => !o && setDialog(null)} title="Archive tender" description="Archived tenders keep their history and are hidden from the default list." onConfirm={(r) => run('archive_tender', { p_tender_id: t.id, p_reason: r }, 'Tender archived')} />
      <DeadlineDialog open={dialog === 'deadline'} onClose={() => setDialog(null)} tz={t.timezone} onConfirm={(kind, at, source, reason) => run('extend_deadline', { p_tender_id: t.id, p_kind: kind, p_new_at: at, p_source: source, p_reason: reason }, 'Deadline updated')} />
      <AssignDialog open={dialog === 'assign'} onClose={() => setDialog(null)} tenderId={t.id} />
      {dialog === 'delete' && <DeleteTenderDialog tender={t} onClose={() => setDialog(null)} />}
    </div>
  );
}

function CompleteIntakeButton({ tenderId }: { tenderId: string }) {
  const invalidate = useInvalidateTender();
  const complete = useAction(() => rpc('complete_intake', { p_tender_id: tenderId }), {
    success: 'Intake complete. Feasibility is next.',
    onSuccess: () => invalidate(tenderId),
  });
  return <Button variant="success" loading={complete.isPending} onClick={() => complete.mutate()}>Complete intake</Button>;
}

function DeadlineDialog({ open, onClose, tz, onConfirm }: { open: boolean; onClose: () => void; tz: string; onConfirm: (kind: string, at: string | null, source: string, reason: string) => Promise<unknown> }) {
  const [kind, setKind] = React.useState('SUBMISSION');
  const [value, setValue] = React.useState('');
  const [source, setSource] = React.useState('');
  return (
    <ReasonDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Change deadline"
      description="The original deadline stays in the history with its source."
      onConfirm={async (r) => {
        if (!value || !source.trim()) throw new Error('New date and source are required');
        if (source.trim().length > MAX_LEN.title) throw new Error(`Source can be up to ${MAX_LEN.title} characters`);
        await onConfirm(kind, localInputToIso(value, tz), source, r);
      }}
    >
      <Field label="Deadline" htmlFor="dl-kind">
        <Select
          id="dl-kind"
          value={kind}
          onValueChange={(v) => setKind(v)}
          options={[
            { value: 'SUBMISSION', label: 'Bid submission' },
            { value: 'BID_OPENING', label: 'Bid opening' },
          ]}
        />
      </Field>
      <Field label={`New date and time (${tz})`} required htmlFor="dl-new">
        <DateTimePicker id="dl-new" value={value} onChange={setValue} />
      </Field>
      <Field label="Source (e.g. corrigendum 2 on the portal)" required htmlFor="dl-src">
        <Input id="dl-src" maxLength={MAX_LEN.title} value={source} onChange={(e) => setSource(e.target.value)} />
      </Field>
    </ReasonDialog>
  );
}

function AccessCard({ tenderId }: { tenderId: string }) {
  const assignments = useAssignments(tenderId);
  const profiles = useProfiles();
  const teams = useTeams();
  const rows = assignments.data ?? [];
  return (
    <Card>
      <CardHeader title="People with access" description="Editors can edit this tender without removing items; members have view-only access. Admins see every tender." />
      <CardBody className="text-sm">
        {rows.length === 0 ? (
          <p className="text-muted">No editors or members added. Only admins can see this tender.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {rows.map((a) => {
              const p = a.user_id ? profiles.data?.find((x) => x.id === a.user_id) : undefined;
              const isEditor = effectiveUserRole(p) === 'EDITOR';
              return (
                <li key={a.id} className="inline-flex items-center gap-1.5 rounded-full bg-sunken px-3 py-1 text-[13px]">
                  <span>{a.user_id ? profileName(profiles.data, a.user_id) : `Team: ${teams.data?.find((x) => x.id === a.team_id)?.name ?? '—'}`}</span>
                  {isEditor && <span className="text-xs text-muted">· Editor</span>}
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

function AssignDialog({ open, onClose, tenderId }: { open: boolean; onClose: () => void; tenderId: string }) {
  const assignments = useAssignments(tenderId);
  if (!open || !assignments.data) return null;
  return (
    <AssignForm
      tenderId={tenderId}
      onClose={onClose}
      initialUsers={assignments.data.filter((a) => a.user_id).map((a) => a.user_id!)}
      initialTeams={assignments.data.filter((a) => a.team_id).map((a) => a.team_id!)}
    />
  );
}

function AssignForm({ tenderId, onClose, initialUsers, initialTeams }: { tenderId: string; onClose: () => void; initialUsers: string[]; initialTeams: string[] }) {
  const profiles = useProfiles({ activeOnly: true });
  const teams = useTeams();
  const invalidate = useInvalidateTender();
  const invalidateAccess = useInvalidateAccess();
  const [users, setUsers] = React.useState<string[]>(initialUsers);
  const [teamIds, setTeamIds] = React.useState<string[]>(initialTeams);

  // Refreshes this tender and the Team pages, which show the same assignments.
  const save = useAction(() => rpc('set_tender_assignments', { p_tender_id: tenderId, p_user_ids: users, p_team_ids: teamIds }), {
    success: 'Access updated',
    onSuccess: async () => {
      await Promise.all([invalidate(tenderId), invalidateAccess()]);
      onClose();
    },
  });

  const toggle = (list: string[], set: (v: string[]) => void, id: string, on: boolean) => set(on ? [...list, id] : list.filter((x) => x !== id));
  const members = (profiles.data ?? []).filter((p) => !p.is_admin);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="People with access" description="Editors you add can edit this tender (without removing); members can view it. Admins already see everything." wide
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid gap-6 sm:grid-cols-2">
        <fieldset className="max-h-72 space-y-2 overflow-y-auto">
          <legend className="mb-2 text-[13px] font-medium">Editors &amp; members</legend>
          {members.length === 0 && <p className="text-[13px] text-muted">No editors or members yet. Invite one from Team.</p>}
          {members.map((p) => (
            <label key={p.id} className="flex items-center gap-2 text-sm">
              <Checkbox checked={users.includes(p.id)} onCheckedChange={(c) => toggle(users, setUsers, p.id, c === true)} />
              <span>{p.full_name || p.email}</span>
              <span className="text-xs text-muted">· {effectiveUserRole(p) === 'EDITOR' ? 'Editor' : 'Member'}</span>
            </label>
          ))}
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="mb-2 text-[13px] font-medium">Teams</legend>
          {(teams.data ?? []).length === 0 && <p className="text-[13px] text-muted">No teams.</p>}
          {(teams.data ?? []).map((tm) => (
            <label key={tm.id} className="flex items-center gap-2 text-sm">
              <Checkbox checked={teamIds.includes(tm.id)} onCheckedChange={(c) => toggle(teamIds, setTeamIds, tm.id, c === true)} />
              {tm.name}
            </label>
          ))}
        </fieldset>
      </div>
    </Dialog>
  );
}

function DeadlineHistoryCard({ tenderId, tz }: { tenderId: string; tz: string }) {
  const q = useDeadlineHistory(tenderId);
  if (!q.data?.length) return null;
  return (
    <Card>
      <CardHeader title="Deadline changes" />
      <Table>
        <thead><tr><Th>Deadline</Th><Th>Original</Th><Th>New</Th><Th>Source</Th><Th>Reason</Th><Th>Changed</Th></tr></thead>
        <tbody>
          {q.data.map((d) => (
            <tr key={d.id}>
              <Td>{humanize(d.deadline_kind)}</Td>
              <Td>{fmtDateTime(d.previous_at, tz)}</Td>
              <Td>{fmtDateTime(d.new_at, tz)}</Td>
              <Td>{d.source}</Td>
              <Td>{d.reason}</Td>
              <Td>{fmtDateTime(d.created_at)}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}

const PRIORITY_TONE: Record<string, Tone> = { CRITICAL: 'danger', HIGH: 'warning', MEDIUM: 'neutral', LOW: 'neutral' };

/**
 * Key facts first (money, dates, terms) as tiles, then the rest grouped by who/where/when.
 * Submission deadline and estimated value already sit in the page header, so they are not repeated here.
 */
function TenderDetailsCard({ t, owner }: { t: Tender; owner: string | null }) {
  const openingDays = daysRemaining(t.bid_opening_at, t.timezone);
  const showCountdown = openingDays !== null && !isFinal(t.overall_status);
  const location = [t.location, t.city, t.state].filter(Boolean).join(', ');

  return (
    <Card>
      <CardHeader title="Tender details" />
      <CardBody className="space-y-6">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <KeyFact icon={Wallet} label="EMD" value={t.emd_amount ? fmtMoney(t.emd_amount, t.currency) : null} strong />
          <KeyFact icon={Receipt} label="Tender fee" value={t.tender_fee ? fmtMoney(t.tender_fee, t.currency) : null} />
          <KeyFact
            icon={CalendarClock}
            label="Bid opening"
            value={t.bid_opening_at ? fmtDateTime(t.bid_opening_at, t.timezone) : null}
            extra={showCountdown && (
              <Badge tone={openingDays! < 0 ? 'neutral' : openingDays! <= 3 ? 'warning' : 'success'}>
                {deadlineLabel(t.bid_opening_at, t.timezone)}
              </Badge>
            )}
          />
          <KeyFact icon={ShieldCheck} label="Bid validity" value={t.bid_validity_days ? `${t.bid_validity_days} days` : null} />
          <KeyFact icon={Timer} label="Completion period" value={t.completion_period} />
          <KeyFact
            icon={Flag}
            label="Priority"
            value={<Badge tone={PRIORITY_TONE[t.priority] ?? 'neutral'} className="text-sm">{humanize(t.priority)}</Badge>}
          />
        </dl>

        <div className="grid gap-6 border-t border-border pt-5 md:grid-cols-3">
          <DetailGroup icon={Building2} title="Buyer">
            <Detail label="Buyer" value={t.buyer_name} emphasis />
            <Detail label="Department" value={t.buyer_department} />
            <Detail label="Reference" value={t.buyer_reference} mono />
            <Detail label="Location" value={location || null} />
          </DetailGroup>
          <DetailGroup icon={Globe} title="Source">
            <Detail label={t.categories?.length > 1 ? 'Categories' : 'Category'} value={categoriesLabel(t.categories, t.category)} />
            <Detail label="Third-party collaboration" value={t.third_party_collaboration ? 'Yes' : 'No'} />
            {t.third_party_collaboration && <Detail label="Third party" value={t.third_party_name} />}
            <Detail label="Source" value={`${humanize(t.source_type)}${t.portal_name ? ` · ${t.portal_name}` : ''}`} />
            <Detail label="Portal" value={t.portal_url ? <PortalLink url={t.portal_url} /> : null} />
            <Detail label="Published" value={t.publication_date ? fmtDate(t.publication_date) : null} />
            <Detail label="Timezone" value={t.timezone} />
          </DetailGroup>
          <DetailGroup icon={UserRound} title="Contact and owner">
            <Detail label="Contact" value={t.contact_name} />
            <Detail label="Email" value={t.contact_email && <a className="break-all underline decoration-accent decoration-2 underline-offset-4" href={`mailto:${t.contact_email}`}>{t.contact_email}</a>} />
            <Detail label="Phone" value={t.contact_phone && <a className="underline decoration-accent decoration-2 underline-offset-4" href={`tel:${t.contact_phone}`}>{t.contact_phone}</a>} />
            <Detail label="Owner" value={owner} emphasis />
          </DetailGroup>
        </div>

        {t.notes && (
          <div className="rounded-md border-l-4 border-accent bg-accent-soft/60 px-4 py-3">
            <p className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted uppercase">
              <StickyNote className="h-3.5 w-3.5" aria-hidden /> Notes
            </p>
            <p className="mt-1 text-sm whitespace-pre-wrap break-words">{t.notes}</p>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

type IconType = React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;

/** A highlighted tile for a fact people check before bidding. Missing values stay quiet so filled ones stand out. */
function KeyFact({ icon: Icon, label, value, extra, strong }: { icon: IconType; label: string; value: React.ReactNode; extra?: React.ReactNode; strong?: boolean }) {
  const missing = value === null || value === undefined || value === '';
  return (
    <div className={cn('flex min-w-0 flex-col gap-1 rounded-lg border px-4 py-3', missing ? 'border-dashed border-border bg-surface' : strong ? 'border-accent bg-accent-soft' : 'border-border bg-bg/70')}>
      <dt className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted uppercase">
        <Icon className={cn('h-3.5 w-3.5', missing ? 'text-faint' : 'text-accent-strong')} aria-hidden /> {label}
      </dt>
      <dd className={cn('tabular break-words', missing ? 'text-sm text-faint' : 'text-base font-semibold text-ink')}>
        {missing ? 'Not specified' : value}
      </dd>
      {extra && <dd>{extra}</dd>}
    </div>
  );
}

function DetailGroup({ icon: Icon, title, children }: { icon: IconType; title: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0">
      <h3 className="mb-3 flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted uppercase">
        <Icon className="h-3.5 w-3.5 text-accent-strong" aria-hidden /> {title}
      </h3>
      <dl className="space-y-2.5">{children}</dl>
    </section>
  );
}

function Detail({ label, value, emphasis, mono }: { label: string; value: React.ReactNode; emphasis?: boolean; mono?: boolean }) {
  const missing = value === null || value === undefined || value === '' || value === false;
  return (
    <div className="grid grid-cols-[6.5rem_1fr] gap-3 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className={cn('min-w-0 break-words', missing ? 'text-faint' : emphasis ? 'font-semibold text-ink' : 'text-ink', mono && !missing && 'font-mono text-[13px]')}>
        {missing ? 'Not specified' : value}
      </dd>
    </div>
  );
}

/** Opens the portal only for http(s) links; anything else is shown as text so it can't run script. */
function PortalLink({ url }: { url: string | null }) {
  if (!url) return <>Not specified</>;
  if (!/^https?:\/\//i.test(url)) return <span className="break-all">{url}</span>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="break-all underline decoration-accent decoration-2 underline-offset-4">
      {url}
    </a>
  );
}

/**
 * Permanent delete (admins). The tender number must be typed to confirm and a reason given; the database checks both,
 * writes the audit entry and removes everything under the tender. Uploaded files stay in storage.
 */
function DeleteTenderDialog({ tender: t, onClose }: { tender: Tender; onClose: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [confirmText, setConfirmText] = React.useState('');
  const [reason, setReason] = React.useState('');
  const matches = confirmText.trim() === t.internal_number;
  const remove = useAction(
    () => rpc('delete_tender', { p_tender_id: t.id, p_confirm: confirmText.trim(), p_reason: reason.trim() }),
    {
      success: `Tender ${t.internal_number} deleted`,
      onSuccess: async () => {
        onClose();
        navigate('/tenders', { replace: true });
        qc.removeQueries({ queryKey: tenderKeys.detail(t.id) });
        await Promise.all([
          qc.invalidateQueries({ queryKey: tenderKeys.lists }),
          qc.invalidateQueries({ queryKey: ['dashboard'] }),
        ]);
      },
    },
  );

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !remove.isPending && onClose()}
      title={`Delete ${t.internal_number} permanently`}
      description="This removes the tender and everything under it: feasibility, estimates and quotations, checklist, document records, comments and history. It cannot be undone. The audit log keeps a record. To hide a tender but keep its data, archive it instead."
      footer={<>
        <Button variant="outline" onClick={onClose} disabled={remove.isPending}>Cancel</Button>
        <Button variant="danger" loading={remove.isPending} disabled={!matches || !reason.trim()} onClick={() => remove.mutate()}>Delete permanently</Button>
      </>}
    >
      <div className="space-y-3">
        <Field label={`Type ${t.internal_number} to confirm`} htmlFor="del-confirm">
          <Input id="del-confirm" autoComplete="off" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} aria-invalid={confirmText !== '' && !matches} />
        </Field>
        <Field label="Reason" htmlFor="del-reason" hint="Recorded in the audit log">
          <Textarea id="del-reason" maxLength={MAX_LEN.text} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}
