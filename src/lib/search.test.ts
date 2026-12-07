import { describe, expect, it } from 'vitest';
import { sanitizeSearchTerm, tenderSearchFilter } from './search';

describe('tender search filter', () => {
  it('strips filter syntax and wildcards, escapes underscores', () => {
    expect(sanitizeSearchTerm(' a%b*c,(d)"e ')).toBe('a b c d e');
    expect(sanitizeSearchTerm('TF_2026')).toBe(String.raw`TF\_2026`);
  });

  it('returns null when nothing is left to search', () => {
    expect(tenderSearchFilter('%%,()')).toBeNull();
    expect(tenderSearchFilter('abc')).toContain('title.ilike.%abc%');
  });
});
