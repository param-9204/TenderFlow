import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { useAuth } from '@/app/auth';
import { rpc, supabase, unwrap } from '@/lib/supabase';
import { fmtDateTime } from '@/lib/dates';
import { humanize } from '@/lib/status';
import { cn } from '@/lib/utils';
import { Card, CardHeader, Table, Td, Th } from '@/components/ui/layout';
import { EmptyState, PageHeader, QueryView } from '@/components/common';
import { useProfiles, profileName } from '@/features/users/api';
import { STAGES, type TenderListRow } from '@/types/tender';
import type { AuditLog } from '@/types/core';
import { DeadlineCell, ThirdPartyCell } from '@/features/tenders/TenderListPage';
import { StageProgress } from '@/components/StageProgress';
import { clickableRow } from '@/lib/clickableRow';

type Summary = Record<
  'active' | 'draft' | 'feasibility' | 'estimation' | 'documents' | 'submitted' | 'stopped' |
  'documents_pending' | 'due_7_days' | 'overdue', number
>;

const PIPELINE: { key: keyof Summary; status: string }[] = [
  { key: 'draft', status: 'DRAFT' },
  { key: 'feasibility', status: 'FEASIBILITY_REVIEW' },
  { key: 'estimation', status: 'ESTIMATION_IN_PROGRESS' },
  { key: 'documents', status: 'DOCUMENT_PREPARATION' },
  { key: 'submitted', status: 'SUBMITTED' },
];

export function DashboardPage() {
  const { profile, can } = useAuth();
  const navigate = useNavigate();
  const canReadAudit = can('audit_logs', 'read');
  const profiles = useProfiles({ enabled: canReadAudit });
  const summary = useQuery({ queryKey: ['dashboard', 'summary'], queryFn: () => rpc<Summary>('dashboard_summary') });
  const upcoming = useQuery({
    queryKey: ['dashboard', 'upcoming'],
    queryFn: async () =>
      (await unwrap(
        supabase.from('tender_list_v').select('*').is('archived_at', null)
          .not('overall_status', 'in', '(SUBMITTED,STOPPED)')
          .not('submission_deadline_at', 'is', null)
          .order('submission_deadline_at').limit(8),
      )) as TenderListRow[],
  });
  const activity = useQuery({
    queryKey: ['dashboard', 'activity'],
    enabled: canReadAudit,
    queryFn: async () =>
      (await unwrap(supabase.from('audit_logs').select('*').not('tender_id', 'is', null).order('created_at', { ascending: false }).limit(10))) as AuditLog[],
  });
  const firstName = (profile?.full_name || '').split(' ')[0];

  return (
    <div className="space-y-6">
      <PageHeader title={firstName ? `Good to see you, ${firstName}` : 'Dashboard'} description="Where every tender stands today." />

      <QueryView query={summary}>
        {(s) => (
          <>
            <Card className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-border px-5 py-3">
                <h2 className="text-[15px] font-semibold">Pipeline</h2>
                <span className="text-[13px] text-muted"><span className="font-semibold text-ink tabular">{s.active}</span> active · {s.stopped} stopped</span>
              </div>
              <ol className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
                {PIPELINE.map((p, i) => {
                  const stage = STAGES[i];
                  return (
                    <li key={p.key} className="border-border not-last:border-r max-lg:border-b">
                      <Link to={`/tenders?status=${p.status}`} className="group block px-5 py-4 hover:bg-bg">
                        <span className="text-[11px] font-semibold tracking-wide text-faint uppercase">{stage.phase} · {i + 1}</span>
                        <span className="mt-1 block text-[13px] text-muted group-hover:text-ink">{stage.short}</span>
                        <span className={cn('mt-2 block text-3xl font-semibold tabular', s[p.key] === 0 && 'text-faint')}>{s[p.key] ?? 0}</span>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            </Card>

            <div className="grid gap-3 sm:grid-cols-3">
              <Attention label="Deadline passed, not submitted" value={s.overdue} tone="danger" to="/tenders" />
              <Attention label="Deadline in the next 7 days" value={s.due_7_days} tone="warning" to="/tenders?sort=submission_deadline_at&dir=asc" />
              <Attention label="Mandatory documents not ready" value={s.documents_pending} tone="neutral" to="/tenders?status=DOCUMENT_PREPARATION" />
            </div>
          </>
        )}
      </QueryView>

      <div className={cn('grid gap-6', can('audit_logs', 'read') && 'xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]')}>
        <Card>
          <CardHeader
            title="Next deadlines"
            description="Active tenders, soonest first"
            actions={<Link to="/tenders" className="inline-flex items-center gap-1 text-[13px] font-medium hover:underline">All tenders <ArrowRight className="h-3.5 w-3.5" /></Link>}
          />
          <QueryView query={upcoming} empty={<EmptyState title="No active tenders with a deadline" />}>
            {(rows) => (
              <Table>
                <thead><tr><Th>Tender</Th><Th>Deadline</Th><Th>Third party</Th><Th>Progress</Th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} {...clickableRow(() => navigate(`/tenders/${r.id}`))}>
                      <Td>
                        <div className="font-mono text-[11px] text-muted">{r.internal_number}</div>
                        <div className="font-medium">{r.title}</div>
                        <div className="text-xs text-muted">{r.buyer_name}</div>
                      </Td>
                      <Td><DeadlineCell iso={r.submission_deadline_at} tz={r.timezone} /></Td>
                      {/* Blank when there is no third-party collaboration. */}
                      <Td>{r.third_party_collaboration && <ThirdPartyCell name={r.third_party_name} />}</Td>
                      <Td><StageProgress row={r} /></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </QueryView>
        </Card>

        {can('audit_logs', 'read') && (
          <Card>
            <CardHeader title="Recent activity" />
            <QueryView query={activity} empty={<EmptyState title="No activity yet" />}>
              {(rows) => (
                <ul className="divide-y divide-border">
                  {rows.map((a) => (
                    <li key={a.id} className="px-5 py-3 text-[13px]">
                      <Link className="font-medium hover:underline" to={`/tenders/${a.tender_id}/activity`}>{humanize(a.entity_type)}</Link>{' '}
                      <span className="text-muted">{humanize(a.action).toLowerCase()}</span>
                      <div className="mt-0.5 text-xs text-muted">{a.actor_id ? profileName(profiles.data, a.actor_id) : a.actor_label} · {fmtDateTime(a.created_at)}</div>
                    </li>
                  ))}
                </ul>
              )}
            </QueryView>
          </Card>
        )}
      </div>
    </div>
  );
}

function Attention({ label, value, tone, to }: { label: string; value: number; tone: 'danger' | 'warning' | 'neutral'; to: string }) {
  const bar = tone === 'danger' ? 'bg-danger' : tone === 'warning' ? 'bg-warning' : 'bg-faint';
  return (
    <Link to={to} className="group relative flex items-center justify-between gap-3 overflow-hidden rounded-lg border border-border bg-surface py-3.5 pr-4 pl-5 hover:border-border-strong">
      <span className={cn('absolute inset-y-0 left-0 w-1', value > 0 ? bar : 'bg-border')} aria-hidden />
      <span className="text-[13px] text-muted group-hover:text-ink">{label}</span>
      <span className={cn('text-2xl font-semibold tabular', value === 0 && 'text-faint')}>{value ?? 0}</span>
    </Link>
  );
}
