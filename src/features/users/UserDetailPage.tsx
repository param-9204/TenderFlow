import * as React from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '@/app/auth';
import { rpc } from '@/lib/supabase';
import { fmtDateTime } from '@/lib/dates';
import { effectiveUserRole } from '@/lib/permissions';
import { useAction } from '@/lib/useAction';
import { cn } from '@/lib/utils';
import type { UserRole } from '@/types/core';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardBody, CardHeader } from '@/components/ui/layout';
import { EmptyState, ErrorState, LoadingState, PageHeader, ReasonDialog } from '@/components/common';
import { useInvalidateAccess, useProfiles, useUserAssignments } from './api';
import { TenderPicker } from './TenderPicker';

const ROLE_OPTIONS: { value: UserRole; title: string; text: string }[] = [
  { value: 'MEMBER', title: 'Member', text: 'Only views the tenders they are added to.' },
  { value: 'EDITOR', title: 'Editor', text: 'Full access to only the tenders they are added to, including deleting items and files. Cannot delete the tender itself.' },
  { value: 'ADMIN', title: 'Admin', text: 'Sees and manages every tender, users and settings.' },
];

export function UserDetailPage() {
  const { id } = useParams();
  const profiles = useProfiles();
  const assignments = useUserAssignments();
  const { can, profile: me } = useAuth();
  const invalidateAccess = useInvalidateAccess();
  const [dialog, setDialog] = React.useState<'role' | 'active' | null>(null);
  const [nextRole, setNextRole] = React.useState<UserRole>('MEMBER');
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

  const userRole = effectiveUserRole(user);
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
              <Button variant="outline" onClick={() => { setNextRole(userRole); setDialog('role'); }}>Change role</Button>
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
          <div className="px-5 py-4">
            <p className="text-xs text-muted">Access</p>
            <p className="mt-1">
              {userRole === 'ADMIN' ? (
                <Badge tone="info">Admin</Badge>
              ) : userRole === 'EDITOR' ? (
                <Badge tone="warning">Editor · selected bids</Badge>
              ) : (
                'Member · view only'
              )}
            </p>
          </div>
          <div className="px-5 py-4"><p className="text-xs text-muted">Status</p><p className="mt-1">{user.is_active ? <Badge tone="success">Active</Badge> : <Badge tone="danger">Deactivated</Badge>}</p></div>
          <div className="px-5 py-4"><p className="text-xs text-muted">Joined</p><p className="mt-1 text-sm">{fmtDateTime(user.created_at)}</p></div>
        </div>
      </Card>

      {userRole === 'ADMIN' ? (
        <p className="rounded-md bg-sunken px-4 py-3 text-[13px] text-muted">Admins see and manage every tender.</p>
      ) : (
        <Card>
          <CardHeader
            title={userRole === 'EDITOR' ? 'Tenders this editor can edit' : 'Tenders this member can see'}
            description={userRole === 'EDITOR'
              ? 'They can do everything in these tenders except delete or archive the tender, or change who has access. Team access is managed under Teams.'
              : "They can view each tender's summary, checklist and documents. Team access is managed under Teams."}
            actions={canEdit && dirty && <Button size="sm" loading={saveTenders.isPending} onClick={() => saveTenders.mutate(selected)}>Save</Button>}
          />
          <CardBody>
            {canEdit ? <TenderPicker value={selected} onChange={setTenderIds} /> : <p className="text-sm">{assigned.length} tender(s)</p>}
          </CardBody>
        </Card>
      )}

      <ReasonDialog
        open={dialog === 'role'}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Change user role"
        description="Updates what this user can view and edit."
        onConfirm={async (reason) => {
          if (nextRole === userRole) throw new Error('Choose a different role');
          await rpc('set_user_role', { p_user_id: id, p_role: nextRole, p_reason: reason });
          await invalidateAccess();
          toast.success('Access updated');
        }}
      >
        <fieldset className="space-y-2">
          <legend className="mb-1 text-[13px] font-medium">Role</legend>
          {ROLE_OPTIONS.map((opt) => (
            <label
              key={opt.value}
              className={cn(
                'flex cursor-pointer gap-3 rounded-md border p-3',
                nextRole === opt.value ? 'border-ink bg-bg' : 'border-border-strong hover:border-faint',
              )}
            >
              <input
                type="radio"
                name="user-role"
                className="mt-1 accent-[#161616]"
                checked={nextRole === opt.value}
                onChange={() => setNextRole(opt.value)}
              />
              <span>
                <span className="block text-sm font-medium">{opt.title}</span>
                <span className="block text-xs text-muted">{opt.text}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </ReasonDialog>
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
