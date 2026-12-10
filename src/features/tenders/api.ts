import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '@/lib/supabase';
import { tenderSearchFilter } from '@/lib/search';
import type {
  StageInstance, StatusHistoryRow, Tender, TenderDocument, TenderListRow,
} from '@/types/tender';
import type { AuditLog } from '@/types/core';

/**
 * One key tree. Lists live under ['tenders', ...]; everything about one tender lives under
 * ['tender', id, ...] so invalidating ['tender', id] refreshes all of it.
 */
export const tenderKeys = {
  lists: ['tenders'] as const,
  list: (f: TenderFilters, page: number, pageSize: number) => ['tenders', 'list', f, page, pageSize] as const,
  search: (term: string) => ['tenders', 'search', term] as const,
  detail: (id: string | undefined) => ['tender', id] as const,
  stages: (id: string | undefined) => ['tender', id, 'stages'] as const,
  history: (id: string | undefined) => ['tender', id, 'history'] as const,
  audit: (id: string | undefined) => ['tender', id, 'audit'] as const,
  assignments: (id: string | undefined) => ['tender', id, 'assignments'] as const,
  deadlines: (id: string | undefined) => ['tender', id, 'deadlines'] as const,
  documentsBase: (id: string | undefined) => ['tender', id, 'documents'] as const,
  documents: (id: string | undefined, opts: object = {}) => ['tender', id, 'documents', opts] as const,
  comments: (id: string | undefined, entityType?: string, entityId?: string | null) =>
    (entityType ? ['tender', id, 'comments', entityType, entityId ?? null] : ['tender', id, 'comments']) as readonly unknown[],
};

export interface TenderFilters {
  q?: string;
  status?: string;
  category?: string;
  priority?: string;
  manager?: string;
  from?: string;
  to?: string;
  archived?: boolean;
  sort?: string;
  dir?: 'asc' | 'desc';
}

/** List columns that can be sorted (column ids on the Tenders page). */
export const SORTABLE = [
  'title', 'buyer_name', 'estimated_value', 'submission_deadline_at', 'document_count', 'third_party_collaboration',
  'overall_status', 'priority', 'updated_at', 'created_at',
] as const;
/**
 * Column ids that sort by another field: the Tender column by when it was added (its number follows that order),
 * priority by importance and progress by stage order (ranks from tender_list_v).
 */
const SORT_COLUMN: Record<string, string> = { title: 'created_at', priority: 'priority_rank', overall_status: 'status_rank' };

/** Newest tenders first unless a column is chosen. */
const DEFAULT_SORT = { column: 'created_at', ascending: false };

/** Order for the list and the CSV export. Ties fall back to newest first, then id, so pages never overlap. */
function applySort(q: Filterable, f: TenderFilters): Filterable {
  const chosen = (SORTABLE as readonly string[]).includes(f.sort ?? '') ? f.sort! : null;
  const column = chosen ? (SORT_COLUMN[chosen] ?? chosen) : DEFAULT_SORT.column;
  const ascending = chosen ? (f.dir ?? 'asc') === 'asc' : DEFAULT_SORT.ascending;
  q = q.order(column, { ascending, nullsFirst: false });
  if (column !== 'created_at') q = q.order('created_at', { ascending: false });
  return q.order('id', { ascending: true });
}

// Supabase filter builder; typed loosely because the builder's generics differ per select().
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Filterable = any;

function applyFilters(q: Filterable, f: TenderFilters): Filterable {
  const search = f.q ? tenderSearchFilter(f.q) : null;
  if (search) q = q.or(search);
  if (f.status) q = q.eq('overall_status', f.status);
  // Any of the tender's categories matches.
  if (f.category) q = q.contains('categories', [f.category]);
  if (f.priority) q = q.eq('priority', f.priority);
  if (f.manager) q = q.eq('manager_id', f.manager);
  if (f.from) q = q.gte('submission_deadline_at', f.from);
  if (f.to) q = q.lte('submission_deadline_at', f.to);
  q = f.archived ? q.not('archived_at', 'is', null) : q.is('archived_at', null);
  return q;
}

export function useTenderList(f: TenderFilters, page: number, pageSize = 25) {
  return useQuery({
    queryKey: tenderKeys.list(f, page, pageSize),
    placeholderData: (prev) => prev,
    queryFn: async () => {
      let q = supabase.from('tender_list_v').select('*', { count: 'exact' });
      q = applySort(applyFilters(q, f), f);
      const { data, error, count } = await q.range(page * pageSize, page * pageSize + pageSize - 1);
      if (error) throw error;
      return { rows: (data ?? []) as TenderListRow[], total: count ?? 0 };
    },
  });
}

export async function fetchTendersForExport(f: TenderFilters): Promise<TenderListRow[]> {
  let q = supabase.from('tender_list_v').select('*');
  q = applySort(applyFilters(q, f), f);
  return (await unwrap(q.limit(5000))) as TenderListRow[];
}

export function useTender(id: string | undefined) {
  return useQuery({
    queryKey: tenderKeys.detail(id),
    enabled: !!id,
    queryFn: async () => (await unwrap(supabase.from('tenders').select('*').eq('id', id!).single())) as Tender,
  });
}

export function useStages(tenderId: string | undefined) {
  return useQuery({
    queryKey: tenderKeys.stages(tenderId),
    enabled: !!tenderId,
    queryFn: async () =>
      (await unwrap(supabase.from('tender_stage_instances').select('*').eq('tender_id', tenderId!).order('sort_order'))) as StageInstance[],
  });
}

export function useStatusHistory(tenderId: string | undefined) {
  return useQuery({
    queryKey: tenderKeys.history(tenderId),
    enabled: !!tenderId,
    queryFn: async () =>
      (await unwrap(
        supabase.from('tender_status_history').select('*').eq('tender_id', tenderId!).order('created_at', { ascending: false }),
      )) as StatusHistoryRow[],
  });
}

export function useTenderAudit(tenderId: string | undefined) {
  return useQuery({
    queryKey: tenderKeys.audit(tenderId),
    enabled: !!tenderId,
    queryFn: async () =>
      (await unwrap(
        supabase.from('audit_logs').select('*').eq('tender_id', tenderId!).order('created_at', { ascending: false }).limit(300),
      )) as AuditLog[],
  });
}

export function useAssignments(tenderId: string | undefined) {
  return useQuery({
    queryKey: tenderKeys.assignments(tenderId),
    enabled: !!tenderId,
    queryFn: async () =>
      (await unwrap(
        supabase.from('tender_assignments').select('id, user_id, team_id, assigned_at').eq('tender_id', tenderId!).is('removed_at', null),
      )) as { id: string; user_id: string | null; team_id: string | null; assigned_at: string }[],
  });
}

export function useDeadlineHistory(tenderId: string | undefined) {
  return useQuery({
    queryKey: tenderKeys.deadlines(tenderId),
    enabled: !!tenderId,
    queryFn: async () =>
      (await unwrap(supabase.from('tender_deadlines').select('*').eq('tender_id', tenderId!).order('created_at', { ascending: false }))) as {
        id: string; deadline_kind: string; previous_at: string | null; new_at: string | null; source: string; reason: string; created_at: string;
      }[],
  });
}

export function useTenderDocuments(tenderId: string | undefined, opts: { category?: string; module?: string } = {}) {
  const category = opts.category;
  const moduleKey = opts.module;
  const select = React.useCallback(
    (rows: TenderDocument[]) => (category ? rows.filter((d) => d.category === category) : rows),
    [category],
  );
  return useQuery({
    queryKey: tenderKeys.documents(tenderId, moduleKey ? { module: moduleKey } : {}),
    enabled: !!tenderId,
    select,
    queryFn: async () => {
      // Two foreign keys link these tables (version → document, document → current version); name the one to embed,
      // otherwise PostgREST answers 300 Multiple Choices.
      let q = supabase.from('documents').select('*, document_versions!document_versions_document_id_fkey(*)').eq('tender_id', tenderId!).is('archived_at', null);
      if (moduleKey) q = q.eq('module_key', moduleKey);
      const rows = (await unwrap(q.order('created_at', { ascending: false }))) as TenderDocument[];
      for (const d of rows) d.document_versions?.sort((a, b) => b.version_no - a.version_no);
      return rows;
    },
  });
}

export function useComments(tenderId: string | undefined, entityType: string, entityId?: string | null) {
  return useQuery({
    queryKey: tenderKeys.comments(tenderId, entityType, entityId),
    enabled: !!tenderId,
    queryFn: async () => {
      let q = supabase.from('comments').select('*').eq('tender_id', tenderId!).eq('entity_type', entityType);
      q = entityId ? q.eq('entity_id', entityId) : q.is('entity_id', null);
      return (await unwrap(q.order('created_at'))) as { id: string; body: string; author_id: string; created_at: string }[];
    },
  });
}

export type SearchHit = Pick<TenderListRow, 'id' | 'internal_number' | 'title' | 'buyer_name' | 'buyer_reference' | 'overall_status'>;

/** Quick search for the header search box (at most 8 matches). */
export function useTenderSearch(term: string) {
  const filter = tenderSearchFilter(term);
  return useQuery({
    queryKey: tenderKeys.search(term),
    enabled: !!filter && term.trim().length >= 2,
    queryFn: async () =>
      (await unwrap(
        supabase.from('tender_list_v').select('id, internal_number, title, buyer_name, buyer_reference, overall_status').or(filter!).limit(8),
      )) as SearchHit[],
  });
}

export async function postComment(tenderId: string, entityType: string, entityId: string | null | undefined, body: string) {
  await unwrap(supabase.from('comments').insert({ tender_id: tenderId, entity_type: entityType, entity_id: entityId ?? null, body }));
}

/** Invalidate everything for a tender after a workflow action. */
export function useInvalidateTender() {
  const qc = useQueryClient();
  return (tenderId: string) =>
    Promise.all([
      qc.invalidateQueries({ queryKey: tenderKeys.detail(tenderId) }),
      qc.invalidateQueries({ queryKey: tenderKeys.lists }),
      qc.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
}
