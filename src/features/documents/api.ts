import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '@/lib/supabase';
import { humanize } from '@/lib/status';

export interface ChecklistItem {
  id: string;
  tender_id: string;
  requirement_id: string | null;
  title: string;
  description: string | null;
  category: string;
  clause_ref: string | null;
  is_mandatory: boolean;
  owner_id: string | null;
  due_date: string | null;
  status: string;
  document_id: string | null;
  accepted_version_id: string | null;
  expiry_date: string | null;
  signature_required: boolean;
  notarization_required: boolean;
  original_required: boolean;
  reviewer_id: string | null;
  review_comments: string | null;
  rejection_reason: string | null;
  na_reason: string | null;
  sort_order: number;
}

export const DOC_CATEGORIES = ['SOURCE', 'COMPANY_PROFILE', 'CASE_STUDY', 'TEAM_CVS', 'CERTIFICATION', 'TECHNICAL_PROPOSAL', 'FINANCIAL_PROPOSAL',
  'TAX', 'PENALTY', 'TERMS_AND_CONDITIONS', 'OTHER'];

const DOC_CATEGORY_LABELS: Record<string, string> = {
  SOURCE: 'Tender document',
  TEAM_CVS: 'Team CVs',
  CERTIFICATION: 'Certification (ISO / CMMI)',
  PENALTY: 'Penalty',
  TERMS_AND_CONDITIONS: 'Terms & conditions',
};

/** Document category label; other codes (including older ones) are shown in readable form. */
export const docCategoryLabel = (c: string | null | undefined) => (c ? (DOC_CATEGORY_LABELS[c] ?? humanize(c)) : '—');

/** Category options for a select: the standard list, plus the current value if it is an older code. */
export const docCategoryOptions = (current?: string | null) =>
  current && !DOC_CATEGORIES.includes(current) ? [...DOC_CATEGORIES, current] : DOC_CATEGORIES;

/** Accepted or not applicable: nothing left to do on the item. */
export const CHECKLIST_DONE = ['ACCEPTED', 'NOT_APPLICABLE'];

export const checklistKeys = {
  all: (tenderId: string) => ['tender', tenderId, 'checklist'] as const,
};

export function useChecklist(tenderId: string) {
  return useQuery({
    queryKey: checklistKeys.all(tenderId),
    queryFn: async () =>
      (await unwrap(supabase.from('tender_checklist_items').select('*').eq('tender_id', tenderId).order('sort_order').order('created_at'))) as ChecklistItem[],
  });
}

export async function saveChecklistItem(tenderId: string, id: string | undefined, payload: Record<string, unknown>) {
  if (id) await unwrap(supabase.from('tender_checklist_items').update(payload).eq('id', id));
  else await unwrap(supabase.from('tender_checklist_items').insert({ ...payload, tender_id: tenderId }));
}

export async function deleteChecklistItem(id: string) {
  await unwrap(supabase.from('tender_checklist_items').delete().eq('id', id));
}

/**
 * Deletes several rows in one statement: if the database refuses any of them, none is deleted.
 * Returns how many were deleted; rows the user may not delete are skipped by row-level security.
 */
export async function deleteChecklistItems(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const rows = await unwrap(supabase.from('tender_checklist_items').delete().in('id', ids).select('id'));
  return (rows as { id: string }[] | null)?.length ?? 0;
}

export const PENALTY_TERM_KINDS = ['PENALTY', 'TERMS'] as const;
export type PenaltyTermKind = (typeof PENALTY_TERM_KINDS)[number];

export const PENALTY_TERM_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type PenaltyTermSeverity = (typeof PENALTY_TERM_SEVERITIES)[number];

export const PENALTY_TERM_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'MITIGATED', 'NOT_APPLICABLE'] as const;
export type PenaltyTermStatus = (typeof PENALTY_TERM_STATUSES)[number];

const PENALTY_KIND_LABELS: Record<PenaltyTermKind, string> = {
  PENALTY: 'Penalty',
  TERMS: 'Terms & conditions',
};

export const penaltyKindLabel = (k: string | null | undefined) =>
  (k ? (PENALTY_KIND_LABELS[k as PenaltyTermKind] ?? humanize(k)) : '—');

export interface PenaltyTermItem {
  id: string;
  tender_id: string;
  kind: PenaltyTermKind;
  title: string;
  description: string | null;
  clause_ref: string | null;
  penalty_amount: string | null;
  severity: PenaltyTermSeverity;
  status: PenaltyTermStatus;
  owner_id: string | null;
  due_date: string | null;
  document_id: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export const penaltyTermsKeys = {
  all: (tenderId: string) => ['tender', tenderId, 'penalty-terms'] as const,
};

export function usePenaltyTerms(tenderId: string) {
  return useQuery({
    queryKey: penaltyTermsKeys.all(tenderId),
    queryFn: async () =>
      (await unwrap(
        supabase.from('tender_penalty_terms').select('*').eq('tender_id', tenderId).order('sort_order').order('created_at'),
      )) as PenaltyTermItem[],
  });
}

export async function savePenaltyTerm(tenderId: string, id: string | undefined, payload: Record<string, unknown>) {
  if (id) await unwrap(supabase.from('tender_penalty_terms').update(payload).eq('id', id));
  else await unwrap(supabase.from('tender_penalty_terms').insert({ ...payload, tender_id: tenderId }));
}

export async function deletePenaltyTerm(id: string) {
  await unwrap(supabase.from('tender_penalty_terms').delete().eq('id', id));
}
