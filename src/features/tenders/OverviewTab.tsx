import * as React from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Archive, CalendarClock, OctagonX, Pencil, UserPlus } from 'lucide-react';
import { useAuth } from '@/app/auth';
import { rpc } from '@/lib/supabase';
import { fmtDate, fmtDateTime, localInputToIso } from '@/lib/dates';
import { fmtMoney } from '@/lib/money';
import { humanize } from '@/lib/status';
import { isFinal } from '@/lib/workflow';
import { notSpecified } from '@/lib/utils';
import { useAction } from '@/lib/useAction';
import { MAX_LEN } from '@/lib/validation';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, Input, Select } from '@/components/ui/form-controls';
import { Card, CardBody, CardHeader, Dialog, Table, Td, Th } from '@/components/ui/layout';
import { DateTimePicker } from '@/components/ui/date-picker';
import { KeyValue, ReasonDialog } from '@/components/common';
import { useInvalidateAccess, useProfiles, useTeams, profileName } from '@/features/users/api';
import { categoryLabel } from '@/types/tender';
import type { TabProps } from './types';
import { useAssignments, useDeadlineHistory, useInvalidateTender } from './api';

export function OverviewTab({ tender: t }: TabProps) {
  const { can, isAdmin } = useAuth();
  const profiles = useProfiles();
  const invalidate = useInvalidateTender();
  const [dialog, setDialog] = React.useState<'stop' | 'archive' | 'deadline' | 'assign' | null>(null);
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
      {!isAdmin && (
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

      <Card>
        <CardHeader title="Tender details" />
        <CardBody>
          <KeyValue
            items={[
              ['Category', categoryLabel(t.category)],
              ['Source', `${humanize(t.source_type)}${t.portal_name ? ` · ${t.portal_name}` : ''}`],
              ['Portal', <PortalLink url={t.portal_url} />],
              ['Location', [t.location, t.city, t.state].filter(Boolean).join(', ') || 'Not specified'],
              ['Estimated value', fmtMoney(t.estimated_value, t.currency)],
              ['Buyer', notSpecified(t.buyer_name)],
              ['Department', notSpecified(t.buyer_department)],
              ['EMD', t.emd_amount ? fmtMoney(t.emd_amount, t.currency) : 'Not specified'],
              ['Tender fee', fmtMoney(t.tender_fee, t.currency)],
              ['Bid validity', t.bid_validity_days ? `${t.bid_validity_days} days` : 'Not specified'],
              ['Completion period', notSpecified(t.completion_period)],
              ['Publication date', fmtDate(t.publication_date)],
              ['Bid opening', fmtDateTime(t.bid_opening_at, t.timezone)],
              ['Timezone', t.timezone],
              ['Contact', [t.contact_name, t.contact_email, t.contact_phone].filter(Boolean).join(' · ') || 'Not specified'],
              ['Priority', humanize(t.priority)],
              ['Owner', profileName(profiles.data, t.manager_id)],
            ]}
          />
          {t.notes && <p className="mt-5 border-t border-border pt-4 text-sm whitespace-pre-wrap">{t.notes}</p>}
        </CardBody>
      </Card>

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
      <CardHeader title="People with access" description="Members see this tender's summary, checklist and documents. Admins see every tender." />
      <CardBody className="text-sm">
        {rows.length === 0 ? (
          <p className="text-muted">No members added. Only admins can see this tender.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {rows.map((a) => (
              <li key={a.id} className="rounded-full bg-sunken px-3 py-1 text-[13px]">
                {a.user_id ? profileName(profiles.data, a.user_id) : `Team: ${teams.data?.find((x) => x.id === a.team_id)?.name ?? '—'}`}
              </li>
            ))}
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
    <Dialog open onOpenChange={(o) => !o && onClose()} title="People with access" description="Members you add can view this tender's documents. Admins already see everything." wide
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid gap-6 sm:grid-cols-2">
        <fieldset className="max-h-72 space-y-2 overflow-y-auto">
          <legend className="mb-2 text-[13px] font-medium">Members</legend>
          {members.length === 0 && <p className="text-[13px] text-muted">No members yet. Invite one from Team.</p>}
          {members.map((p) => (
            <label key={p.id} className="flex items-center gap-2 text-sm">
              <Checkbox checked={users.includes(p.id)} onCheckedChange={(c) => toggle(users, setUsers, p.id, c === true)} />
              {p.full_name || p.email}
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
