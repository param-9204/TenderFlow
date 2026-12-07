/** Columns matched by the tender search box and the global search. */
const SEARCH_COLUMNS = ['internal_number', 'title', 'buyer_name', 'buyer_reference'];

/**
 * Makes user input safe for a PostgREST `or(...ilike...)` filter.
 * Strips characters that break the filter syntax or act as wildcards (`% * , ( ) " \`)
 * and escapes `_` so it matches a literal underscore.
 */
export function sanitizeSearchTerm(raw: string): string {
  return raw.replace(/[%*,()"\\]/g, ' ').replace(/\s+/g, ' ').trim().replace(/_/g, '\\_');
}

/** `or()` clause matching the term in every search column, or null when nothing is left to search. */
export function tenderSearchFilter(raw: string): string | null {
  const term = sanitizeSearchTerm(raw);
  if (!term) return null;
  return SEARCH_COLUMNS.map((c) => `${c}.ilike.%${term}%`).join(',');
}
