import type { Tone } from '@/components/ui/layout';

export function humanize(s: string | null | undefined): string {
  if (!s) return '—';
  return s
    .toLowerCase()
    .split('_')
    .join(' ')
    .replace(/^\w/, (c) => c.toUpperCase());
}

/** Short names for the tender status, used everywhere a status is shown. */
const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  FEASIBILITY_REVIEW: 'Feasibility',
  ESTIMATION_IN_PROGRESS: 'Estimation',
  DOCUMENT_PREPARATION: 'Documents',
  SUBMITTED: 'Submitted',
  STOPPED: 'Stopped',
  // stage and item statuses
  NOT_STARTED: 'Not started',
  IN_PROGRESS: 'In progress',
  WAITING_FOR_INFORMATION: 'Waiting for info',
  REVISION_REQUIRED: 'Changes needed',
  COMPLETED: 'Done',
  NOT_APPLICABLE: 'Not applicable',
  NEED_INFO: 'Need information',
  NOT_FEASIBLE: 'Not feasible',
  MAYBE: 'Maybe',
  FINAL: 'Final',
};

export function statusLabel(s: string | null | undefined): string {
  if (!s) return '—';
  return STATUS_LABEL[s] ?? humanize(s);
}

const SUCCESS = ['COMPLETED', 'ACCEPTED', 'SUBMITTED', 'FEASIBLE', 'UPLOADED', 'FINAL', 'MITIGATED'];
const DANGER = ['REJECTED', 'FAIL', 'FAILED', 'STOPPED', 'EXPIRED', 'NOT_FEASIBLE', 'CRITICAL'];
const WARNING = ['WAITING_FOR_INFORMATION', 'REVISION_REQUIRED', 'UNDER_REVIEW', 'NEED_INFO', 'MAYBE', 'HIGH', 'STALE', 'REQUESTED'];
const INFO = ['IN_PROGRESS', 'FEASIBILITY_REVIEW', 'ESTIMATION_IN_PROGRESS', 'DOCUMENT_PREPARATION', 'DRAFT', 'ACKNOWLEDGED'];

export function statusTone(s: string | null | undefined): Tone {
  if (!s) return 'neutral';
  if (SUCCESS.includes(s)) return 'success';
  if (DANGER.includes(s)) return 'danger';
  if (WARNING.includes(s)) return 'warning';
  if (INFO.includes(s)) return 'info';
  return 'neutral';
}

export const STATUS_HELP: Record<string, string> = {
  DRAFT: 'Tender is being registered',
  FEASIBILITY_REVIEW: 'Checking the criteria and deciding whether we can do the work',
  ESTIMATION_IN_PROGRESS: 'Costing and preparing the quotation',
  DOCUMENT_PREPARATION: 'Building the checklist, uploading and accepting documents',
  SUBMITTED: 'The bid is submitted with the documents from the checklist',
  STOPPED: 'The company decided not to continue with this tender',
};
