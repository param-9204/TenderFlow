import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '@/app/auth';
import { effectiveUserRole, type ModuleKey } from '@/lib/permissions';
import { deadlineLabel, daysRemaining, fmtDateTime } from '@/lib/dates';
import { fmtMoney } from '@/lib/money';
import { isFinal } from '@/lib/workflow';
import { Badge, Card, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/layout';
import { ErrorState, LoadingState } from '@/components/common';
import { StatusBadge } from '@/components/StatusBadge';
import type { Tender } from '@/types/tender';
import type { TabProps } from './types';
import { useTender } from './api';
import { OverviewTab } from './OverviewTab';
import { ActivityTab } from './ActivityTab';
import { StageStepper } from './StageStepper';
import { SubmittedTab } from './SubmittedTab';
import { FeasibilityTab } from '@/features/feasibility/FeasibilityTab';
import { EstimationTab } from '@/features/estimation/EstimationTab';
import { DocumentsStageTab } from '@/features/documents/ChecklistTab';
import { PenaltyTermsTab } from '@/features/documents/PenaltyTermsTab';
import { TenderDocumentsStrip } from '@/features/documents/TenderDocuments';
import { AllDocumentsTab } from '@/features/documents/DocumentsTab';

/**
 * Each tab shows only when the user can read its module. Members hold read on tenders, checklist and
 * documents only, so they see Overview, Documents & checklist, All documents and Submitted; Feasibility, Estimation
 * and Activity stay hidden instead of showing empty or error screens.
 */
const TABS: { key: string; label: string; module: ModuleKey; Component: React.ComponentType<TabProps>; when?: (t: Tender) => boolean; editors?: boolean }[] = [
  { key: 'overview', label: 'Overview', module: 'tenders', Component: OverviewTab },
  { key: 'feasibility', label: 'Feasibility', module: 'feasibility', Component: FeasibilityTab },
  { key: 'estimation', label: 'Estimation & quotation', module: 'estimation', Component: EstimationTab },
  { key: 'documents', label: 'Documents & checklist', module: 'documents', Component: DocumentsStageTab },
  { key: 'terms', label: 'Penalty, terms & conditions', module: 'documents', Component: PenaltyTermsTab },
  { key: 'submitted', label: 'Submitted', module: 'tenders', Component: SubmittedTab, when: (t) => t.overall_status === 'SUBMITTED' },
  { key: 'activity', label: 'Activity', module: 'audit_logs', Component: ActivityTab, editors: true },
  { key: 'files', label: 'All documents', module: 'documents', Component: AllDocumentsTab },
];

export function TenderWorkspacePage() {
  const { id, tab = 'overview' } = useParams();
  const navigate = useNavigate();
  const { can, profile } = useAuth();
  // Editors don't hold the org-wide audit log, but the database shows them this tender's activity.
  const isEditor = effectiveUserRole(profile) === 'EDITOR';
  const tender = useTender(id);

  if (tender.isLoading) return <LoadingState rows={8} />;
  if (tender.error || !tender.data) return <ErrorState error={tender.error ?? 'Tender not found'} onRetry={() => tender.refetch()} />;
  const t = tender.data;
  const visible = TABS.filter((x) => (can(x.module, 'read') || (x.editors && isEditor)) && (!x.when || x.when(t)));
  const canOpen = (key: string) => visible.some((x) => x.key === key);
  const active = visible.find((x) => x.key === tab) ?? visible[0];
  const days = daysRemaining(t.submission_deadline_at, t.timezone);
  const open = (key: string) => navigate(`/tenders/${t.id}/${key}`, { replace: true });

  return (
    <div className="space-y-6">
      <Link to="/tenders" className="inline-flex items-center gap-1 text-[13px] text-muted hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> Tenders
      </Link>

      <Card>
        <div className="grid divide-y divide-border sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
          <div className="min-w-0 px-4 py-2.5 sm:col-span-2">
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-muted">
              {t.internal_number}
              {t.is_demo && <Badge tone="warning" dot={false} className="font-sans">Demo</Badge>}
              {t.archived_at && <Badge dot={false} className="font-sans">Archived</Badge>}
              <StatusBadge status={t.overall_status} className="ml-auto font-sans" />
            </div>
            <h1 className="mt-0.5 text-lg leading-snug font-semibold tracking-tight break-words">{t.title}</h1>
            {(t.buyer_name || t.buyer_reference) && (
              <p className="text-[13px] text-muted">{[t.buyer_name, t.buyer_reference].filter(Boolean).join(' · ')}</p>
            )}
          </div>
          <Fact label="Submission deadline">
            <span className="tabular">{fmtDateTime(t.submission_deadline_at, t.timezone)}</span>
            {days !== null && !isFinal(t.overall_status) && (
              <Badge className="ml-2" tone={days < 0 ? 'danger' : days <= 3 ? 'warning' : 'neutral'}>{deadlineLabel(t.submission_deadline_at, t.timezone)}</Badge>
            )}
          </Fact>
          <Fact label="Estimated value"><span className="tabular">{fmtMoney(t.estimated_value, t.currency)}</span></Fact>
        </div>
        {can('documents', 'read') && (
          <div className="border-t border-border px-4 py-2">
            <TenderDocumentsStrip tenderId={t.id} />
          </div>
        )}
        <div className="border-t border-border px-4 py-3">
          <StageStepper tender={t} canOpen={canOpen} onOpen={open} />
          {t.overall_status === 'STOPPED' && t.stopped_reason && (
            <p className="mt-3 rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger-ink">Stopped: {t.stopped_reason}</p>
          )}
        </div>
      </Card>

      <Tabs value={active.key} onValueChange={open}>
        <TabsList>
          {visible.map((x) => (
            <TabsTrigger key={x.key} value={x.key}>{x.label}</TabsTrigger>
          ))}
        </TabsList>
        {visible.map((x) => (
          <TabsContent key={x.key} value={x.key} className="pt-5">
            {x.key === active.key && <x.Component tender={t} />}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="px-4 py-2.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm">{children}</dd>
    </div>
  );
}
