import { useQuery } from '@tanstack/react-query';
import { rpc, supabase, unwrap } from '@/lib/supabase';
import { sum } from '@/lib/money';
import type { PricingMethod } from '@/lib/pricing';

export interface EstimateVersion {
  id: string;
  tender_id: string;
  estimate_id: string;
  version_no: number;
  status: 'DRAFT' | 'FINAL' | 'SUPERSEDED';
  pricing_method: PricingMethod;
  pricing_pct: string;
  assumptions: string | null;
  exclusions: string | null;
  notes: string | null;
  direct_cost: string;
  overhead_total: string;
  contingency_total: string;
  indirect_cost: string;
  total_cost: string;
  quoted_price: string;
  profit: string;
  tax_total: string;
  quoted_price_incl_tax: string;
  content_hash: string | null;
  based_on_version_id: string | null;
  finalized_by: string | null;
  finalized_at: string | null;
  created_by: string | null;
  created_at: string;
}

export interface EstimateItem {
  id: string;
  version_id: string;
  item_no: string;
  /** Optional since lines need no required fields. */
  title: string | null;
  /** Scope of the work item. */
  description: string | null;
  /** Which table the line sits in; decides its fields. */
  line_category: LineCategory;
  /** AMC only: length of the contract (blank counts as 1). Total rate = yearly rate × years. */
  contract_years: number | null;
  /** AMC only: rate per year. */
  yearly_rate: string;
  /** Other only: the direct amount that is priced. */
  fixed_amount: string;
  /** Other only: amount per year, for information (not priced). */
  yearwise_amount: string | null;
  /** No longer edited; older lines keep theirs. */
  role: Role;
  /** Total effort for the line (person-hours). */
  total_hours: string;
  /** Generated: total_hours ÷ developers. Display only. */
  hours_per_dev: string;
  /** No longer edited; older lines keep theirs (default 1). */
  developers: number;
  hourly_rate: string;
  overhead_pct: string;
  contingency_pct: string;
  tax_rate_pct: string;
  rate_basis: string | null;
  notes: string | null;
  sort_order: number;
  /** Generated: equals total_hours. */
  effort_hours: string;
  direct_amount: string;
  overhead_amount: string;
  contingency_amount: string;
}

export interface CostHead {
  id: string;
  version_id: string;
  head: string;
  description: string | null;
  amount: string;
}

export interface QuotationTerms {
  id: string;
  version_id: string;
  payment_terms: string | null;
  advance_payment: string | null;
  retention: string | null;
  performance_security: string | null;
  delivery_schedule: string | null;
  warranty: string | null;
  price_validity: string | null;
  taxes_duties: string | null;
  exclusions: string | null;
  notes: string | null;
  reviewed: boolean;
}

/** Line categories, in table order. */
export const LINE_CATEGORIES = ['DEVELOPMENT', 'AMC', 'OTHER'] as const;
export type LineCategory = (typeof LINE_CATEGORIES)[number];

export const LINE_CATEGORY_LABELS: Record<LineCategory, string> = {
  DEVELOPMENT: 'Development Costs',
  AMC: 'AMC',
  OTHER: 'Other',
};

export const MAX_CONTRACT_YEARS = 99;

export const ROLES = ['FRONTEND', 'BACKEND', 'FULL_STACK', 'MOBILE', 'UI_UX', 'QA', 'DEVOPS', 'BUSINESS_ANALYST', 'PROJECT_MANAGER', 'OTHER'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  FRONTEND: 'Frontend developer',
  BACKEND: 'Backend developer',
  FULL_STACK: 'Full-stack developer',
  MOBILE: 'Mobile developer',
  UI_UX: 'UI/UX designer',
  QA: 'QA engineer',
  DEVOPS: 'DevOps engineer',
  BUSINESS_ANALYST: 'Business analyst',
  PROJECT_MANAGER: 'Project manager',
  OTHER: 'Other',
};

export const roleLabel = (r: string) => ROLE_LABELS[r as Role] ?? r;

/** Total effort in person-hours across items. */
export const totalEffortHours = (items: Pick<EstimateItem, 'effort_hours'>[]) => sum(items.map((i) => i.effort_hours));

/** Estimate data lives under the tender, so a tender refresh also refreshes the estimate. */
export const estimateKeys = {
  all: (tenderId: string) => ['tender', tenderId, 'estimate'] as const,
  versions: (tenderId: string) => ['tender', tenderId, 'estimate', 'versions'] as const,
  content: (tenderId: string, versionId: string | undefined) => ['tender', tenderId, 'estimate', 'content', versionId] as const,
  final: (tenderId: string) => ['tender', tenderId, 'estimate', 'final'] as const,
};

export function useEstimateVersions(tenderId: string) {
  return useQuery({
    queryKey: estimateKeys.versions(tenderId),
    queryFn: async () =>
      (await unwrap(supabase.from('estimate_versions').select('*').eq('tender_id', tenderId).order('version_no', { ascending: false }))) as EstimateVersion[],
  });
}

export function useVersionContent(tenderId: string, versionId: string | undefined) {
  return useQuery({
    queryKey: estimateKeys.content(tenderId, versionId),
    enabled: !!versionId,
    queryFn: async () => {
      const [items, heads, terms] = await Promise.all([
        unwrap(supabase.from('estimate_items').select('*').eq('version_id', versionId!).order('sort_order').order('item_no')),
        unwrap(supabase.from('estimate_cost_heads').select('*').eq('version_id', versionId!).order('head')),
        unwrap(supabase.from('quotation_terms').select('*').eq('version_id', versionId!).maybeSingle()),
      ]);
      return { items: items as EstimateItem[], heads: heads as CostHead[], terms: terms as QuotationTerms | null };
    },
  });
}

/** The final quotation's headline figures (Submitted tab). */
export function useFinalQuote(tenderId: string, enabled: boolean) {
  return useQuery({
    queryKey: estimateKeys.final(tenderId),
    enabled,
    queryFn: async () =>
      (await unwrap(
        supabase.from('estimate_versions').select('version_no, quoted_price, quoted_price_incl_tax').eq('tender_id', tenderId).eq('status', 'FINAL').maybeSingle(),
      )) as Pick<EstimateVersion, 'version_no' | 'quoted_price' | 'quoted_price_incl_tax'> | null,
  });
}

const recalculate = (versionId: string) => rpc('recalculate_estimate_version', { p_version_id: versionId });

export async function saveEstimateItem(tenderId: string, versionId: string, id: string | undefined, payload: Record<string, unknown>, sortOrder: number) {
  if (id) await unwrap(supabase.from('estimate_items').update(payload).eq('id', id));
  else await unwrap(supabase.from('estimate_items').insert({ ...payload, tender_id: tenderId, version_id: versionId, sort_order: sortOrder }));
  await recalculate(versionId);
}

export async function deleteEstimateItem(versionId: string, id: string) {
  await unwrap(supabase.from('estimate_items').delete().eq('id', id));
  await recalculate(versionId);
}


export async function saveTerms(id: string, payload: Record<string, unknown>) {
  await unwrap(supabase.from('quotation_terms').update(payload).eq('id', id));
}
