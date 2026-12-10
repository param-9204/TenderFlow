import { humanize } from '@/lib/status';

/** One status per stage, plus STOPPED. Order matters: it is the flow. */
export const OVERALL_STATUSES = [
  'DRAFT', 'FEASIBILITY_REVIEW', 'ESTIMATION_IN_PROGRESS', 'DOCUMENT_PREPARATION', 'SUBMITTED', 'STOPPED',
] as const;
export type OverallStatus = (typeof OVERALL_STATUSES)[number];

/** Phase groups the five stages into start, middle and final for the compact progress view. */
export const STAGES = [
  { key: 'INTAKE', label: 'Intake', short: 'Intake', status: 'DRAFT', tab: 'overview', phase: 'Start' },
  { key: 'FEASIBILITY', label: 'Feasibility', short: 'Feasibility', status: 'FEASIBILITY_REVIEW', tab: 'feasibility', phase: 'Start' },
  { key: 'ESTIMATION', label: 'Estimation & quotation', short: 'Estimation', status: 'ESTIMATION_IN_PROGRESS', tab: 'estimation', phase: 'Middle' },
  { key: 'DOCUMENTS', label: 'Documents & checklist', short: 'Documents', status: 'DOCUMENT_PREPARATION', tab: 'documents', phase: 'Middle' },
  { key: 'SUBMITTED', label: 'Submitted', short: 'Submitted', status: 'SUBMITTED', tab: 'submitted', phase: 'Final' },
] as const;
export type StageKey = (typeof STAGES)[number]['key'];
export const PHASES = ['Start', 'Middle', 'Final'] as const;

export type StageStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'WAITING_FOR_INFORMATION' | 'REVISION_REQUIRED' | 'COMPLETED' | 'STOPPED';

export const CATEGORIES = ['WEB_APP', 'MOBILE_APP', 'CUSTOM_SOFTWARE', 'MAINTENANCE_SUPPORT', 'STAFF_AUGMENTATION', 'CONSULTING', 'OTHER'] as const;

const CATEGORY_LABELS: Record<string, string> = {
  WEB_APP: 'Web application',
  MOBILE_APP: 'Mobile app',
  CUSTOM_SOFTWARE: 'Custom software',
  MAINTENANCE_SUPPORT: 'Maintenance and support',
  STAFF_AUGMENTATION: 'Staff augmentation',
  CONSULTING: 'Consulting',
  OTHER: 'Other',
};

/** Tender category label; unknown (older) codes are shown in readable form. */
export const categoryLabel = (c: string | null | undefined) => (c ? (CATEGORY_LABELS[c] ?? humanize(c)) : '—');

/** All categories of a tender, comma-separated. Falls back to the single (primary) category for older rows. */
export const categoriesLabel = (cats: readonly string[] | null | undefined, primary?: string | null) =>
  cats && cats.length ? cats.map(categoryLabel).join(', ') : categoryLabel(primary);

export const SOURCES = ['GOV_PORTAL', 'GEM', 'EPROCUREMENT', 'WEBSITE', 'EMAIL', 'NEWSPAPER', 'REFERRAL', 'OTHER'] as const;
export const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;

export interface Tender {
  id: string;
  organization_id: string;
  internal_number: string;
  title: string;
  buyer_name: string | null;
  buyer_department: string | null;
  buyer_reference: string | null;
  /** First of categories; kept in sync by the database. */
  category: (typeof CATEGORIES)[number];
  categories: (typeof CATEGORIES)[number][];
  third_party_collaboration: boolean;
  /** Set only when third_party_collaboration is true. */
  third_party_name: string | null;
  source_type: (typeof SOURCES)[number];
  portal_name: string | null;
  portal_url: string | null;
  state: string | null;
  city: string | null;
  location: string | null;
  publication_date: string | null;
  submission_deadline_at: string | null;
  bid_opening_at: string | null;
  timezone: string;
  currency: string;
  estimated_value: string | null;
  emd_amount: string | null;
  tender_fee: string | null;
  bid_validity_days: number | null;
  completion_period: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  manager_id: string | null;
  priority: (typeof PRIORITIES)[number];
  description: string | null;
  notes: string | null;
  overall_status: OverallStatus;
  current_stage: StageKey;
  stopped_reason: string | null;
  last_status_change_at: string;
  is_demo: boolean;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TenderListRow {
  id: string;
  internal_number: string;
  title: string;
  buyer_name: string | null;
  buyer_reference: string | null;
  category: string;
  categories: string[];
  third_party_collaboration: boolean;
  /** Set only when third_party_collaboration is true. */
  third_party_name: string | null;
  /** Tender documents uploaded with the tender (list view). */
  document_count: number;
  created_at: string;
  city: string | null;
  state: string | null;
  estimated_value: string | null;
  currency: string;
  submission_deadline_at: string | null;
  timezone: string;
  overall_status: OverallStatus;
  current_stage: StageKey;
  current_stage_status: StageStatus | null;
  manager_id: string | null;
  manager_name: string | null;
  priority: string;
  updated_at: string;
  last_status_change_at: string;
  is_demo: boolean;
  stopped_reason: string | null;
}

export interface StageInstance {
  id: string;
  tender_id: string;
  stage_key: StageKey;
  sort_order: number;
  status: StageStatus;
  owner_id: string | null;
  started_at: string | null;
  completed_at: string | null;
  blocked_reason: string | null;
}

export interface StatusHistoryRow {
  id: number;
  scope: 'OVERALL' | 'STAGE';
  stage_key: string | null;
  from_status: string | null;
  to_status: string;
  reason: string | null;
  related_version: string | null;
  actor_id: string | null;
  created_at: string;
}

export interface TenderDocument {
  id: string;
  tender_id: string;
  module_key: string;
  category: string;
  title: string;
  current_version_id: string | null;
  review_status: 'NOT_REVIEWED' | 'UNDER_REVIEW' | 'ACCEPTED' | 'REJECTED' | 'REVISION_REQUIRED';
  expiry_date: string | null;
  archived_at: string | null;
  created_at: string;
  created_by: string | null;
  document_versions?: DocumentVersion[];
}

export interface DocumentVersion {
  id: string;
  document_id: string;
  version_no: number;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  sha256: string | null;
  upload_status: 'PENDING' | 'UPLOADED' | 'FAILED';
  uploaded_by: string;
  uploaded_at: string | null;
  created_at: string;
}
