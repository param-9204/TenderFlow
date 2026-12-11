import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '@/lib/supabase';

export type FeasibilityDecision = 'FEASIBLE' | 'NOT_FEASIBLE';
export type CriterionStatus = 'FEASIBLE' | 'NOT_FEASIBLE';
/** ELIGIBILITY = "Tender criteria", SCORE = "Score criteria". */
export type CriterionKind = 'ELIGIBILITY' | 'SCORE';

export interface FeasibilityAssessment {
  id: string;
  /** Older records can hold NEED_INFO or HOLD. */
  result: FeasibilityDecision | 'NEED_INFO' | 'HOLD';
  recommendation: string | null;
  notes: string | null;
  decided_by: string;
  decided_at: string;
}

export interface FeasibilityCriterion {
  id: string;
  tender_id: string;
  kind: CriterionKind;
  title: string;
  description: string | null;
  status: CriterionStatus;
  sort_order: number;
  created_at: string;
  updated_at: string;
  created_by: string | null;
}

export const feasibilityKeys = {
  all: (tenderId: string) => ['tender', tenderId, 'feasibility'] as const,
  decisions: (tenderId: string) => ['tender', tenderId, 'feasibility', 'decisions'] as const,
  criteria: (tenderId: string) => ['tender', tenderId, 'feasibility', 'criteria'] as const,
};

export function useFeasibilityDecisions(tenderId: string) {
  return useQuery({
    queryKey: feasibilityKeys.decisions(tenderId),
    queryFn: async () =>
      (await unwrap(supabase.from('feasibility_assessments').select('*').eq('tender_id', tenderId).order('decided_at', { ascending: false }))) as FeasibilityAssessment[],
  });
}

export function useFeasibilityCriteria(tenderId: string) {
  return useQuery({
    queryKey: feasibilityKeys.criteria(tenderId),
    queryFn: async () =>
      (await unwrap(
        supabase.from('feasibility_criteria').select('*').eq('tender_id', tenderId).order('sort_order').order('created_at'),
      )) as FeasibilityCriterion[],
  });
}

export async function saveCriterion(
  tenderId: string,
  id: string | undefined,
  payload: { title: string; description: string | null; status: CriterionStatus },
  sortOrder: number,
  kind: CriterionKind,
) {
  if (id) await unwrap(supabase.from('feasibility_criteria').update(payload).eq('id', id));
  else await unwrap(supabase.from('feasibility_criteria').insert({ ...payload, kind, tender_id: tenderId, sort_order: sortOrder }));
}

/** Saves one or more fields of an existing criterion (inline grid edits). */
export async function updateCriterion(
  id: string,
  patch: Partial<Pick<FeasibilityCriterion, 'title' | 'description' | 'status'>>,
) {
  await unwrap(supabase.from('feasibility_criteria').update(patch).eq('id', id));
}

export async function deleteCriterion(id: string) {
  await unwrap(supabase.from('feasibility_criteria').delete().eq('id', id));
}

/**
 * Deletes several rows in one statement: if the database refuses any of them, none is deleted.
 * Returns how many were deleted; rows the user may not delete are skipped by row-level security.
 */
export async function deleteCriteria(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const rows = await unwrap(supabase.from('feasibility_criteria').delete().in('id', ids).select('id'));
  return (rows as { id: string }[] | null)?.length ?? 0;
}
