import * as React from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAuth } from '@/app/auth';
import { rpc } from '@/lib/supabase';
import { useAction } from '@/lib/useAction';
import { zName, zText } from '@/lib/validation';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, Input, Textarea } from '@/components/ui/form-controls';
import { Card, CardHeader, Dialog, Table, Td, Th } from '@/components/ui/layout';
import { EmptyState, QueryView } from '@/components/common';
import { useInvalidateAccess, useProfiles, useTeams } from './api';

const teamSchema = z.object({
  name: zName(),
  description: zText(),
  members: z.array(z.string()),
});
type TeamForm = z.infer<typeof teamSchema>;

interface Editing extends TeamForm {
  id: string | null;
}

export function TeamsCard() {
  const teams = useTeams();
  const { can } = useAuth();
  const [editing, setEditing] = React.useState<Editing | null>(null);
  const canEdit = can('users', 'update');

  return (
    <Card>
      <CardHeader
        title="Teams"
        description="Optional. Add a team to a tender to give all its members access at once."
        actions={canEdit && <Button size="sm" variant="outline" onClick={() => setEditing({ id: null, name: '', description: '', members: [] })}>New team</Button>}
      />
      <QueryView query={teams} empty={<EmptyState title="No teams" />}>
        {(data) => (
          <Table>
            <thead><tr><Th>Team</Th><Th>Members</Th><Th /></tr></thead>
            <tbody>
              {data.map((t) => (
                <tr key={t.id}>
                  <Td className="font-medium">{t.name}<div className="text-xs font-normal text-muted">{t.description}</div></Td>
                  <Td className="tabular">{t.team_members.length}</Td>
                  <Td className="text-right">
                    {canEdit && (
                      <Button size="sm" variant="ghost" onClick={() => setEditing({ id: t.id, name: t.name, description: t.description ?? '', members: t.team_members.map((m) => m.user_id) })}>Edit</Button>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </QueryView>
      {editing && <TeamDialog key={editing.id ?? 'new'} value={editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function TeamDialog({ value, onClose }: { value: Editing; onClose: () => void }) {
  const profiles = useProfiles({ activeOnly: true });
  const invalidateAccess = useInvalidateAccess();
  const form = useForm<TeamForm>({ resolver: zodResolver(teamSchema), defaultValues: { name: value.name, description: value.description, members: value.members } });
  const { errors } = form.formState;

  const save = useAction(
    (v: TeamForm) => rpc('upsert_team', { p_id: value.id, p_name: v.name, p_description: v.description, p_member_ids: v.members }),
    { success: 'Team saved', onSuccess: async () => { await invalidateAccess(); onClose(); } },
  );
  const submit = form.handleSubmit((v) => save.mutate(v));

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={value.id ? 'Edit team' : 'New team'}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={submit}>Save</Button></>}
    >
      <div className="space-y-4">
        <Field label="Name" required htmlFor="team-name" error={errors.name?.message}>
          <Input id="team-name" aria-invalid={!!errors.name} {...form.register('name')} />
        </Field>
        <Field label="Description" htmlFor="team-desc" error={errors.description?.message}>
          <Textarea id="team-desc" aria-invalid={!!errors.description} {...form.register('description')} />
        </Field>
        <Controller
          control={form.control}
          name="members"
          render={({ field }) => (
            <fieldset className="max-h-60 space-y-2 overflow-y-auto">
              <legend className="mb-1 text-[13px] font-medium">Members</legend>
              {(profiles.data ?? []).map((p) => (
                <label key={p.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={field.value.includes(p.id)}
                    onCheckedChange={(c) => field.onChange(c === true ? [...field.value, p.id] : field.value.filter((x) => x !== p.id))}
                  />
                  {p.full_name || p.email}
                </label>
              ))}
            </fieldset>
          )}
        />
      </div>
    </Dialog>
  );
}
