import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, UserPlus } from 'lucide-react';
import { useAuth } from '@/app/auth';
import { fmtDateTime } from '@/lib/dates';
import { clickableRow } from '@/lib/clickableRow';
import { effectiveUserRole } from '@/lib/permissions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { Badge, Card, Table, Td, Th } from '@/components/ui/layout';
import { EmptyState, PageHeader, QueryView } from '@/components/common';
import { Pagination, useClientPagination } from '@/components/Pagination';
import { useProfiles, useUserAssignments } from './api';
import { InviteUserDialog } from './InviteUserDialog';
import { TeamsCard } from './TeamsCard';

export function UsersPage() {
  const profiles = useProfiles();
  const assignments = useUserAssignments();
  const { can } = useAuth();
  const navigate = useNavigate();
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [search, setSearch] = React.useState('');

  const tenderCount = React.useMemo(() => {
    const m: Record<string, number> = {};
    for (const a of assignments.data ?? []) m[a.user_id] = (m[a.user_id] ?? 0) + 1;
    return m;
  }, [assignments.data]);

  const filtered = React.useMemo(
    () => (profiles.data ?? []).filter((p) => `${p.full_name} ${p.email}`.toLowerCase().includes(search.toLowerCase())),
    [profiles.data, search],
  );
  const { page, setPage, pageSize, setPageSize, total, pagedRows } = useClientPagination(filtered, 25);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Team"
        description="Admins run every tender. Editors can do everything in the tenders you add them to, except delete the tender. Members only view the tenders you add them to."
        actions={can('users', 'create') && <Button onClick={() => setInviteOpen(true)}><UserPlus className="h-4 w-4" /> Invite user</Button>}
      />
      <Card>
        <div className="border-b border-border p-3">
          <div className="relative max-w-xs">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-faint" />
            <Input placeholder="Search name or email" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" aria-label="Search users" />
          </div>
        </div>
        <QueryView query={profiles} empty={<EmptyState title="No users" />}>
          {() => (
            <>
              <Table>
                <thead><tr><Th>Name</Th><Th>Access</Th><Th>Status</Th><Th>Joined</Th></tr></thead>
                <tbody>
                  {pagedRows.map((p) => (
                    <tr key={p.id} {...clickableRow(() => navigate(`/users/${p.id}`))}>
                      <Td>
                        <div className="font-medium">{p.full_name || '—'}</div>
                        <div className="text-xs text-muted">{p.email}</div>
                      </Td>
                      <Td>
                        {effectiveUserRole(p) === 'ADMIN' ? (
                          <Badge tone="info">Admin</Badge>
                        ) : effectiveUserRole(p) === 'EDITOR' ? (
                          <span className="inline-flex flex-wrap items-center gap-1.5 text-[13px]">
                            <Badge tone="warning">Editor</Badge>
                            <span className="text-muted">· {tenderCount[p.id] ?? 0} tender{(tenderCount[p.id] ?? 0) === 1 ? '' : 's'}</span>
                          </span>
                        ) : (
                          <span className="text-[13px]">Member <span className="text-muted">· {tenderCount[p.id] ?? 0} tender{(tenderCount[p.id] ?? 0) === 1 ? '' : 's'}</span></span>
                        )}
                      </Td>
                      <Td>
                        <div className="flex flex-wrap gap-1">
                          {p.is_active ? <Badge tone="success">Active</Badge> : <Badge tone="danger">Deactivated</Badge>}
                          {p.must_change_password && <Badge tone="warning">Invite pending</Badge>}
                        </div>
                      </Td>
                      <Td className="text-[13px] text-muted">{fmtDateTime(p.created_at)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} label="users" />
            </>
          )}
        </QueryView>
      </Card>
      <TeamsCard />
      {inviteOpen && <InviteUserDialog onClose={() => setInviteOpen(false)} />}
    </div>
  );
}
