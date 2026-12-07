import * as React from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '@/app/auth';
import { rpc } from '@/lib/supabase';
import { fmtDateTime } from '@/lib/dates';
import { useAction } from '@/lib/useAction';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardBody, CardHeader } from '@/components/ui/layout';
import { EmptyState, ErrorState, LoadingState, PageHeader, ReasonDialog } from '@/components/common';
import { useInvalidateAccess, useProfiles, useUserAssignments } from './api';
import { TenderPicker } from './TenderPicker';

export function UserDetailPage() {
  const { id } = useParams();
  const profiles = useProfiles();
  const assignments = useUserAssignments();
  const { can, profile: me } = useAuth();
  const invalidateAccess = useInvalidateAccess();
  const [dialog, setDialog] = React.useState<'admin' | 'active' | null>(null);
  const [tenderIds, setTenderIds] = React.useState<string[] | null>(null);

  const saveTenders = useAction((ids: string[]) => rpc('set_user_tenders', { p_user_id: id, p_tender_ids: ids }), {
    success: 'Tender access saved',
    onSuccess: async () => {
      await invalidateAccess();
      setTenderIds(null);
    },
  });

  if (profiles.isLoading || assignments.isLoading) return <LoadingState />;
  const loadError = profiles.error ?? assignments.error;
  if (loadError) return <ErrorState error={loadError} onRetry={() => { profiles.refetch(); assignments.refetch(); }} />;
  const user = profiles.data?.find((p) => p.id === id);
  if (!user) return <EmptyState title="User not found" />;

  const isSelf = user.id === me?.id;
  const canEdit = can('users', 'update') && !isSelf;
  const assigned = (assignments.data ?? []).filter((a) => a.user_id === id).map((a) => a.tender_id);
  const selected = tenderIds ?? assigned;
  const dirty = tenderIds !== null && (tenderIds.length !== assigned.length || tenderIds.some((x) => !assigned.includes(x)));

  return (
    <div className="space-y-6">
      <div>
        <Link to="/users" className="mb-3 inline-flex items-center gap-1 text-[13px] text-muted hover:text-ink"><ArrowLeft className="h-3.5 w-3.5" /> Team</Link>
        <PageHeader
          title={user.full_name || user.email}
          description={user.email}
          actions={canEdit && (
            <>
              <Button variant="outline" onClick={() => setDialog('admin')}>{user.is_admin ? 'Make member' : 'Make admin'}</Button>
              <Button variant={user.is_active ? 'ghost' : 'success'} className={user.is_active ? 'text-danger-ink hover:bg-danger-soft' : undefined} onClick={() => setDialog('active')}>
                {user.is_active ? 'Deactivate' : 'Activate'}
              </Button>
            </>
          )}
        />
      </div>
      {isSelf && <p className="text-[13px] text-muted">You cannot change your own access or status.</p>}

      <Card>
        <div className="grid divide-y divide-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="px-5 py-4"><p className="text-xs text-muted">Access</p><p className="mt-1">{user.is_admin ? <Badge tone="info">Admin</Badge> : 'Member · view only'}</p></div>
          <div className="px-5 py-4"><p className="text-xs text-muted">Status</p><p className="mt-1">{user.is_active ? <Badge tone="success">Active</Badge> : <Badge tone="danger">Deactivated</Badge>}</p></div>
          <div className="px-5 py-4"><p className="text-xs text-muted">Joined</p><p className="mt-1 text-sm">{fmtDateTime(user.created_at)}</p></div>
        </div>
      </Card>

      {user.is_admin ? (
        <p className="rounded-md bg-sunken px-4 py-3 text-[13px] text-muted">Admins see and manage every tender.</p>
      ) : (
        <Card>
          <CardHeader
            title="Tenders this member can see"
            description="They can view each tender's summary, checklist and documents. Team access is managed under Teams."
            actions={canEdit && dirty && <Button size="sm" loading={saveTenders.isPending} onClick={() => saveTenders.mutate(selected)}>Save</Button>}
          />
          <CardBody>
            {canEdit ? <TenderPicker value={selected} onChange={setTenderIds} /> : <p className="text-sm">{assigned.length} tender(s)</p>}
          </CardBody>
        </Card>
      )}

      <ReasonDialog
        open={dialog === 'admin'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={user.is_admin ? 'Make this user a member' : 'Make this user an admin'}
        description={user.is_admin ? 'They will only see the tenders they are added to, read-only.' : 'They will see and manage every tender, users and settings.'}
        onConfirm={async (reason) => {
          await rpc('set_user_admin', { p_user_id: id, p_is_admin: !user.is_admin, p_reason: reason });
          await invalidateAccess();
          toast.success('Access updated');
        }}
      />
      <ReasonDialog
        open={dialog === 'active'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={user.is_active ? 'Deactivate user' : 'Activate user'}
        tone={user.is_active ? 'danger' : 'default'}
        onConfirm={async (reason) => {
          await rpc('set_user_active', { p_user_id: id, p_active: !user.is_active, p_reason: reason });
          await invalidateAccess();
          toast.success('User updated');
        }}
      />
    </div>
  );
}
