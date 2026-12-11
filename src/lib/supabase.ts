import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
// New-style publishable key (sb_publishable_...). Never put a secret key in frontend env.
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

if (!url || !publishableKey) {
  console.error('VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY must be set');
}
if (publishableKey?.startsWith('sb_secret_')) {
  throw new Error('A secret key was configured in the frontend. Use the publishable key.');
}

export const supabase = createClient(url ?? 'http://localhost:54321', publishableKey ?? 'missing', {
  auth: { persistSession: true, autoRefreshToken: true },
});

/** Throws Supabase errors so TanStack Query surfaces them. */
export async function unwrap<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error;
  return data;
}

export async function rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

/**
 * Row writes go through RPC (HTTP POST) rather than PostgREST PATCH / DELETE: some networks answer the browser's
 * CORS preflight without PATCH, which fails the save with "Failed to fetch". The database functions run as the
 * caller, so row-level security, column grants and triggers apply exactly as before.
 */
export type WritableTable =
  | 'tenders' | 'organizations' | 'feasibility_criteria' | 'estimate_items' | 'quotation_terms'
  | 'tender_checklist_items' | 'tender_penalty_terms';
export type DeletableTable = 'feasibility_criteria' | 'estimate_items' | 'tender_checklist_items' | 'tender_penalty_terms';

/** Updates one row by id. Keys whose value is undefined are left unchanged. Returns 1 if the row was updated. */
export async function updateRow(table: WritableTable, id: string, patch: Record<string, unknown>): Promise<number> {
  const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  if (Object.keys(clean).length === 0) return 0;
  return rpc<number>('update_row', { p_table: table, p_id: id, p_patch: clean });
}

/** Deletes rows by id in one statement. Returns how many were deleted (rows the user may not delete are skipped). */
export async function deleteRows(table: DeletableTable, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  return rpc<number>('delete_rows', { p_table: table, p_ids: ids });
}

export async function invokeFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      const parsed = await ctx.json().catch(() => null);
      if (parsed?.error) throw new Error(parsed.error);
    }
    throw error;
  }
  return data as T;
}
