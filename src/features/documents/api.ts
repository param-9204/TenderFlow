import { useQuery } from '@tanstack/react-query';
import { rpc, supabase, unwrap } from '@/lib/supabase';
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

export interface ChecklistBlocker {
  item_id: string;
  title: string;
  status: string;
  problem: string;
}

export const DOC_CATEGORIES = ['SOURCE', 'COMPANY_PROFILE', 'CASE_STUDY', 'TEAM_CVS', 'CERTIFICATION', 'TECHNICAL_PROPOSAL', 'FINANCIAL_PROPOSAL',
  'TAX', 'OTHER'];

const DOC_CATEGORY_LABELS: Record<string, string> = {
  SOURCE: 'Tender document',
  TEAM_CVS: 'Team CVs',
  CERTIFICATION: 'Certification (ISO / CMMI)',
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
  blockers: (tenderId: string) => ['tender', tenderId, 'checklist', 'blockers'] as const,
};

export function useChecklist(tenderId: string) {
  return useQuery({
    queryKey: checklistKeys.all(tenderId),
    queryFn: async () =>
      (await unwrap(supabase.from('tender_checklist_items').select('*').eq('tender_id', tenderId).order('sort_order').order('created_at'))) as ChecklistItem[],
  });
}

export function useChecklistBlockers(tenderId: string) {
  return useQuery({
    queryKey: checklistKeys.blockers(tenderId),
    queryFn: () => rpc<ChecklistBlocker[]>('checklist_blockers', { p_tender_id: tenderId }),
  });
}

export async function saveChecklistItem(tenderId: string, id: string | undefined, payload: Record<string, unknown>) {
  if (id) await unwrap(supabase.from('tender_checklist_items').update(payload).eq('id', id));
  else await unwrap(supabase.from('tender_checklist_items').insert({ ...payload, tender_id: tenderId }));
}

export async function deleteChecklistItem(id: string) {
  await unwrap(supabase.from('tender_checklist_items').delete().eq('id', id));
}
