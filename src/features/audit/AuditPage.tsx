import * as React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { fmtDateTime } from '@/lib/dates';
import { humanize } from '@/lib/status';
import { Input } from '@/components/ui/form-controls';
import { Card, Table, Td, Th } from '@/components/ui/layout';
import { EmptyState, PageHeader, QueryView } from '@/components/common';
import { Pagination } from '@/components/Pagination';
import { useProfiles, profileName } from '@/features/users/api';
import { AuditDiff } from '@/features/tenders/ActivityTab';
import type { AuditLog } from '@/types/core';

export function AuditPage() {
  const profiles = useProfiles();
  const [entity, setEntity] = React.useState('');
  const [action, setAction] = React.useState('');
  const [debouncedFilters, setDebouncedFilters] = React.useState({ entity: '', action: '' });
  const [page, setPage] = React.useState(0);
  const [pageSize, setPageSize] = React.useState(25);

  React.useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedFilters({ entity: entity.trim(), action: action.trim() });
    }, 300);
    return () => clearTimeout(t);
  }, [entity, action]);

  const q = useQuery({
    queryKey: ['audit', debouncedFilters.entity, debouncedFilters.action, page, pageSize],
    placeholderData: (p) => p,
    queryFn: async () => {
      let query = supabase.from('audit_logs').select('*', { count: 'exact' }).order('created_at', { ascending: false }).range(page * pageSize, page * pageSize + pageSize - 1);
      if (debouncedFilters.entity) query = query.ilike('entity_type', `%${debouncedFilters.entity}%`);
      if (debouncedFilters.action) query = query.ilike('action', `%${debouncedFilters.action}%`);
      const { data, error, count } = await query;
      if (error) throw error;
      return { rows: data as AuditLog[], total: count ?? 0 };
    },
  });

  return (
    <div>
      <PageHeader title="Audit log" description="Append-only. Includes user, role and permission changes." />
      <Card>
        <div className="grid gap-2 border-b border-border p-3 sm:grid-cols-3">
          <Input placeholder="Entity (e.g. roles, tenders)" aria-label="Entity" value={entity} onChange={(e) => { setEntity(e.target.value); setPage(0); }} />
          <Input placeholder="Action (e.g. update, assign)" aria-label="Action" value={action} onChange={(e) => { setAction(e.target.value); setPage(0); }} />
        </div>
        <QueryView query={q} isEmpty={(d) => d.rows.length === 0} empty={<EmptyState title="No entries" />}>
          {(d) => (
            <>
              <Table>
                <thead><tr><Th>When</Th><Th>Entity</Th><Th>Action</Th><Th>Tender</Th><Th>Actor</Th><Th>Reason</Th><Th>Changes</Th></tr></thead>
                <tbody>
                  {d.rows.map((a) => (
                    <tr key={a.id}>
                      <Td className="whitespace-nowrap">{fmtDateTime(a.created_at)}</Td>
                      <Td>{humanize(a.entity_type)}<div className="font-mono text-[11px] text-muted">{a.entity_id}</div></Td>
                      <Td>{humanize(a.action)}</Td>
                      <Td>{a.tender_id ? <Link className="text-primary" to={`/tenders/${a.tender_id}/activity`}>Open</Link> : '—'}</Td>
                      <Td>{a.actor_id ? profileName(profiles.data, a.actor_id) : a.actor_label}</Td>
                      <Td className="max-w-xs">{a.reason ?? '—'}</Td>
                      <Td><AuditDiff oldData={a.old_data} newData={a.new_data} /></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              <Pagination
                page={page}
                pageSize={pageSize}
                total={d.total}
                onPageChange={setPage}
                onPageSizeChange={(n) => {
                  setPageSize(n);
                  setPage(0);
                }}
              />
            </>
          )}
        </QueryView>
      </Card>
    </div>
  );
}
