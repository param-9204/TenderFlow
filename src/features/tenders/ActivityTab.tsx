import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { fmtDateTime } from '@/lib/dates';
import { humanize } from '@/lib/status';
import { useAction } from '@/lib/useAction';
import { MAX_LEN } from '@/lib/validation';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form-controls';
import { Card, CardBody, CardHeader, Table, Td, Th } from '@/components/ui/layout';
import { EmptyState, QueryView } from '@/components/common';
import { Pagination, useClientPagination } from '@/components/Pagination';
import { StatusBadge } from '@/components/StatusBadge';
import { useProfiles, profileName } from '@/features/users/api';
import type { TabProps } from './types';
import { postComment, tenderKeys, useComments, useStatusHistory, useTenderAudit } from './api';

export function ActivityTab({ tender: t }: TabProps) {
  const history = useStatusHistory(t.id);
  const audit = useTenderAudit(t.id);
  const profiles = useProfiles();
  const actor = (id: string | null, label?: string | null) => (id ? profileName(profiles.data, id) : label ?? 'System');
  const historyRows = React.useMemo(() => history.data ?? [], [history.data]);
  const auditRows = React.useMemo(() => audit.data ?? [], [audit.data]);
  const historyPager = useClientPagination(historyRows, 10);
  const auditPager = useClientPagination(auditRows, 25);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Comments" />
        <CardBody><Comments tenderId={t.id} entityType="tender" /></CardBody>
      </Card>
      <Card>
        <CardHeader title="Status history" description="Every overall and stage transition with actor and reason." />
        <QueryView query={history} empty={<EmptyState title="No transitions yet" />}>
          {() => (
            <>
              <Table>
                <thead><tr><Th>When</Th><Th>Scope</Th><Th>From</Th><Th>To</Th><Th>Reason</Th><Th>Version</Th><Th>By</Th></tr></thead>
                <tbody>
                  {historyPager.pagedRows.map((h) => (
                    <tr key={h.id}>
                      <Td className="whitespace-nowrap">{fmtDateTime(h.created_at)}</Td>
                      <Td>{h.scope === 'STAGE' ? `Stage: ${humanize(h.stage_key)}` : 'Overall'}</Td>
                      <Td>{h.from_status ? <StatusBadge status={h.from_status} /> : '—'}</Td>
                      <Td><StatusBadge status={h.to_status} /></Td>
                      <Td>{h.reason ?? '—'}</Td>
                      <Td>{h.related_version ?? '—'}</Td>
                      <Td>{actor(h.actor_id)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              <Pagination page={historyPager.page} pageSize={historyPager.pageSize} total={historyPager.total} onPageChange={historyPager.setPage} onPageSizeChange={historyPager.setPageSize} label="transitions" />
            </>
          )}
        </QueryView>
      </Card>
      <Card>
        <CardHeader title="Audit trail" description="Only entries for modules you can read are shown." />
        <QueryView query={audit} empty={<EmptyState title="No audit entries" />}>
          {() => (
            <>
              <Table>
                <thead><tr><Th>When</Th><Th>Entity</Th><Th>Action</Th><Th>Reason</Th><Th>By</Th><Th>Details</Th></tr></thead>
                <tbody>
                  {auditPager.pagedRows.map((a) => (
                    <tr key={a.id}>
                      <Td className="whitespace-nowrap">{fmtDateTime(a.created_at)}</Td>
                      <Td>{humanize(a.entity_type)}</Td>
                      <Td>{humanize(a.action)}</Td>
                      <Td>{a.reason ?? '—'}</Td>
                      <Td>{actor(a.actor_id, a.actor_label)}</Td>
                      <Td><AuditDiff oldData={a.old_data} newData={a.new_data} /></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              <Pagination page={auditPager.page} pageSize={auditPager.pageSize} total={auditPager.total} onPageChange={auditPager.setPage} onPageSizeChange={auditPager.setPageSize} label="entries" />
            </>
          )}
        </QueryView>
      </Card>
    </div>
  );
}

const IGNORED = new Set(['updated_at', 'created_at', 'updated_by', 'organization_id', 'id', 'tender_id']);

export function AuditDiff({ oldData, newData }: { oldData: unknown; newData: unknown }) {
  const o = (oldData ?? {}) as Record<string, unknown>;
  const n = (newData ?? {}) as Record<string, unknown>;
  const keys = Array.from(new Set([...Object.keys(o), ...Object.keys(n)])).filter(
    (k) => !IGNORED.has(k) && JSON.stringify(o[k]) !== JSON.stringify(n[k]),
  );
  if (keys.length === 0) return <span className="text-muted">—</span>;
  return (
    <details>
      <summary className="cursor-pointer text-xs text-primary">{keys.length} field(s)</summary>
      <ul className="mt-1 space-y-0.5 text-xs">
        {keys.slice(0, 20).map((k) => (
          <li key={k}>
            <span className="font-medium">{k}</span>: {fmt(o[k])} → {fmt(n[k])}
          </li>
        ))}
      </ul>
    </details>
  );
}

function fmt(v: unknown): string {
  if (v === undefined || v === null) return '∅';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return s.length > 80 ? `${s.slice(0, 80)}…` : s;
}

export function Comments({ tenderId, entityType, entityId }: { tenderId: string; entityType: string; entityId?: string | null }) {
  const comments = useComments(tenderId, entityType, entityId);
  const profiles = useProfiles();
  const qc = useQueryClient();
  const [body, setBody] = React.useState('');

  const post = useAction(() => postComment(tenderId, entityType, entityId, body.trim()), {
    onSuccess: async () => {
      setBody('');
      await qc.invalidateQueries({ queryKey: tenderKeys.comments(tenderId) });
    },
  });

  return (
    <div className="space-y-2">
      <ul className="space-y-2">
        {(comments.data ?? []).map((c) => (
          <li key={c.id} className="rounded-md bg-bg p-2 text-sm">
            <p className="text-xs text-muted">{profileName(profiles.data, c.author_id)} · {fmtDateTime(c.created_at)}</p>
            <p className="whitespace-pre-wrap">{c.body}</p>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Textarea aria-label="Add a comment" placeholder="Add a comment" maxLength={MAX_LEN.text} value={body} onChange={(e) => setBody(e.target.value)} className="min-h-10" />
        <Button loading={post.isPending} disabled={!body.trim()} onClick={() => post.mutate()}>Post</Button>
      </div>
    </div>
  );
}
