import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCheck } from 'lucide-react';
import { useAuth } from '@/app/auth';
import { rpc } from '@/lib/supabase';
import { fmtDateTime } from '@/lib/dates';
import { fmtMoney } from '@/lib/money';
import { statusLabel } from '@/lib/status';
import { canEditStage } from '@/lib/workflow';
import { useAction } from '@/lib/useAction';
import { clickableRow } from '@/lib/clickableRow';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form-controls';
import { Card, CardHeader, Dialog, Table, Td, Th } from '@/components/ui/layout';
import { EmptyState, ErrorState, LoadingState } from '@/components/common';
import { StatusBadge } from '@/components/StatusBadge';
import { useProfiles, profileName } from '@/features/users/api';
import { useInvalidateTender } from '@/features/tenders/api';
import type { TabProps } from '@/features/tenders/types';
import { estimateKeys, totalEffortHours, useEstimateVersions, useVersionContent, type EstimateVersion } from './api';
import { SummaryCard } from './components/SummaryCard';
import { CompareCard } from './components/CompareCard';
import { ItemsCard } from './components/ItemsCard';

/** Only draft versions can be edited; final and superseded versions are kept as they were. */
const EDITABLE_VERSION = ['DRAFT'];

export function EstimationTab({ tender: t }: TabProps) {
  const { can } = useAuth();
  const versions = useEstimateVersions(t.id);
  const invalidate = useInvalidateTender();
  const qc = useQueryClient();
  const [selected, setSelected] = React.useState<string>();
  const [finalOpen, setFinalOpen] = React.useState(false);
  const [compareWith, setCompareWith] = React.useState<string>('');
  const canChange = canEditStage(t, 'estimation');

  const list = versions.data ?? [];
  const current = list.find((v) => v.id === selected) ?? list[0];
  const content = useVersionContent(t.id, current?.id);
  const compareVersion = list.find((v) => v.id === compareWith && v.id !== current?.id);
  const compareContent = useVersionContent(t.id, compareVersion?.id);
  const editable = !!current && EDITABLE_VERSION.includes(current.status) && can('estimation', 'update') && canChange;
  const canDelete = editable && can('estimation', 'delete');
  const hasOpen = list.some((v) => v.status === 'DRAFT');

  const refresh = () => qc.invalidateQueries({ queryKey: estimateKeys.all(t.id) });

  const newVersion = useAction(() => rpc<string>('create_estimate_version', { p_tender_id: t.id, p_from_version_id: list[0]?.id ?? null }), {
    success: 'New estimate version created',
    onSuccess: async (id) => {
      await refresh();
      setSelected(id);
    },
  });

  const finalize = useAction((versionId: string) => rpc('finalize_quotation', { p_version_id: versionId }), {
    success: t.overall_status === 'ESTIMATION_IN_PROGRESS' ? 'Quotation final. Documents & checklist is next.'
      : t.overall_status === 'DRAFT' || t.overall_status === 'FEASIBILITY_REVIEW' ? 'Quotation final. The tender moves on once feasibility is decided.'
      : 'Quotation final',
    onSuccess: async () => {
      await invalidate(t.id);
      setFinalOpen(false);
    },
  });

  if (versions.isLoading) return <LoadingState />;
  if (versions.error) return <ErrorState error={versions.error} onRetry={() => versions.refetch()} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {list.length > 0 && (
          <Select
            className="w-auto min-w-44"
            aria-label="Estimate version"
            value={current?.id}
            onValueChange={(v) => setSelected(v)}
            options={list.map((v) => ({ value: v.id, label: `v${v.version_no} · ${statusLabel(v.status)}` }))}
          />
        )}
        {can('estimation', 'create') && canChange && !hasOpen && (
          <Button variant={list.length ? 'outline' : 'default'} loading={newVersion.isPending} onClick={() => newVersion.mutate()}>
            {list.length ? `Revise: new version from v${list[0].version_no}` : 'Start estimate'}
          </Button>
        )}
        {editable && <Button variant="success" className="ml-auto" onClick={() => setFinalOpen(true)}><CheckCheck className="h-4 w-4" /> Mark as final</Button>}
        {list.length > 1 && (
          <Select
            className="w-auto min-w-36"
            aria-label="Compare with"
            value={compareWith}
            onValueChange={(v) => setCompareWith(v)}
            options={[
              { value: '', label: 'Compare with…' },
              ...list.filter((v) => v.id !== current?.id).map((v) => ({ value: v.id, label: `v${v.version_no}` })),
            ]}
          />
        )}
      </div>

      {!current ? (
        <EmptyState title="No estimate yet" description={canChange ? 'Start an estimate to add development, AMC and other lines. You can do this before feasibility is decided.' : 'No estimate was prepared for this tender.'} />
      ) : (
        <>
          {current.status === 'SUPERSEDED' && (
            <p className="rounded-md bg-sunken px-4 py-3 text-[13px] text-muted">This version was replaced by a later one. It is kept for reference.</p>
          )}
          {current.status === 'FINAL' && (
            <p className="rounded-md bg-accent-soft px-4 py-3 text-[13px]">
              This is the final quotation for the bid. {canChange ? 'To change it, start a new version and mark that one final.' : 'It is locked at this stage.'}
            </p>
          )}
          <SummaryCard version={current} items={content.data?.items ?? []} heads={content.data?.heads ?? []} currency={t.currency} estimatedValue={t.estimated_value} />
          {compareVersion && (
            <CompareCard
              a={current}
              b={compareVersion}
              aEffort={content.data ? totalEffortHours(content.data.items) : undefined}
              bEffort={compareContent.data ? totalEffortHours(compareContent.data.items) : undefined}
              currency={t.currency}
            />
          )}
          {content.isLoading ? <LoadingState /> : content.error ? <ErrorState error={content.error} onRetry={() => content.refetch()} /> : content.data && (
            <>
              <ItemsCard tenderId={t.id} version={current} items={content.data.items} editable={editable} canDelete={canDelete} currency={t.currency} onSaved={refresh} />
            </>
          )}
          <VersionHistory versions={list} currency={t.currency} onSelect={setSelected} />
        </>
      )}

      <Dialog
        open={finalOpen}
        onOpenChange={setFinalOpen}
        title={`Mark v${current?.version_no} as the final quotation`}
        description={t.overall_status === 'ESTIMATION_IN_PROGRESS'
          ? 'The version locks and the tender moves to Documents & checklist.'
          : t.overall_status === 'DRAFT' || t.overall_status === 'FEASIBILITY_REVIEW'
            ? 'The version locks. Once feasibility is marked yes, the tender goes straight to Documents & checklist.'
            : 'The version locks and replaces the previous final quotation.'}
        footer={<>
          <Button variant="outline" onClick={() => setFinalOpen(false)}>Cancel</Button>
          <Button loading={finalize.isPending} onClick={() => current && finalize.mutate(current.id)}>Mark as final</Button>
        </>}
      >
        <p className="text-[13px] text-muted">Needs at least one effort item. To change it later, start a new version and mark that one final.</p>
      </Dialog>
    </div>
  );
}

function VersionHistory({ versions, currency, onSelect }: { versions: EstimateVersion[]; currency: string; onSelect: (id: string) => void }) {
  const profiles = useProfiles();
  return (
    <Card>
      <CardHeader title="Version history" />
      <Table>
        <thead><tr><Th>Version</Th><Th>Status</Th><Th>Quoted (excl. tax)</Th><Th>Created</Th><Th>Final</Th></tr></thead>
        <tbody>
          {versions.map((v) => (
            <tr key={v.id} {...clickableRow(() => onSelect(v.id))}>
              <Td>v{v.version_no}{v.based_on_version_id && <span className="text-xs text-muted"> (from v{versions.find((x) => x.id === v.based_on_version_id)?.version_no})</span>}</Td>
              <Td><StatusBadge status={v.status} /></Td>
              <Td>{fmtMoney(v.quoted_price, currency)}</Td>
              <Td>{fmtDateTime(v.created_at)} · {profileName(profiles.data, v.created_by)}</Td>
              <Td>{v.finalized_at ? `${fmtDateTime(v.finalized_at)} · ${profileName(profiles.data, v.finalized_by)}` : '—'}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}
