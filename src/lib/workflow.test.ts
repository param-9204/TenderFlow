import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';
import { daysRemaining, localInputToIso, isoToLocalInput } from './dates';

describe('csv export', () => {
  it('escapes quotes and neutralises formulas', () => {
    const csv = toCsv([{ a: '=SUM(A1)', b: 'say "hi", ok' }], [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }]);
    expect(csv).toBe(`A,B\n'=SUM(A1),"say ""hi"", ok"`);
  });
});

describe('dates in tender timezone', () => {
  it('converts local input to UTC and back', () => {
    const iso = localInputToIso('2026-12-01T17:00', 'Asia/Kolkata');
    expect(iso).toBe('2026-12-01T11:30:00.000Z');
    expect(isoToLocalInput(iso, 'Asia/Kolkata')).toBe('2026-12-01T17:00');
  });

  it('counts calendar days in the tender timezone', () => {
    const now = new Date('2026-11-30T20:00:00Z'); // 1 Dec 01:30 in Kolkata
    expect(daysRemaining('2026-12-01T12:00:00Z', 'Asia/Kolkata', now)).toBe(0);
    expect(daysRemaining('2026-12-01T12:00:00Z', 'UTC', now)).toBe(1);
    expect(daysRemaining(null)).toBeNull();
  });
});
