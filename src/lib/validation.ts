import { z } from 'zod';

/** Text length limits used by every form. */
export const MAX_LEN = {
  name: 120,
  title: 200,
  text: 2000,
  longText: 10000,
  url: 2048,
} as const;

/** Required single-line name, trimmed. */
export const zName = (max: number = MAX_LEN.name) => z.string().trim().min(1, 'Required').max(max, `Up to ${max} characters`);

/** Optional text, trimmed. Empty stays an empty string; convert to null when saving. */
export const zText = (max: number = MAX_LEN.text) => z.string().trim().max(max, `Up to ${max} characters`);

/** Required email, trimmed. */
export const zEmail = () => z.string().trim().pipe(z.email('Enter a valid email').max(254));

/** Optional email: empty or a valid address. */
export const zOptionalEmail = () => z.union([z.literal(''), z.email('Enter a valid email').max(254)]).optional();

/** Regex for a non-negative decimal with the given digit limits (matches a Postgres numeric(p, s) column). */
function decimalPattern(intDigits: number, decimals: number): RegExp {
  return new RegExp(`^\\d{1,${intDigits}}(\\.\\d{1,${decimals}})?$`);
}

/**
 * Non-negative decimal kept as a string so money never passes through a float.
 * `allowEmpty` accepts '' (saved as 0 or null by the caller).
 */
function zDecimal(intDigits: number, decimals: number, { allowEmpty = false } = {}) {
  const re = decimalPattern(intDigits, decimals);
  const msg = `Enter a number of 0 or more, up to ${decimals} decimals`;
  return z.string().trim().refine((v) => (allowEmpty && v === '') || re.test(v), msg);
}

/** numeric(18,2) money amounts and rates. */
export const zMoney = (opts?: { allowEmpty?: boolean }) => zDecimal(16, 2, opts);
/** numeric(18,4) quantities. */
/** numeric(12,2) hours, more than zero. */
export const zHours = () => zDecimal(10, 2).refine((v) => Number(v) > 0, 'Enter more than 0');
/** numeric(12,2) hours, or empty (saved as 0). */
export const zOptionalHours = () => zDecimal(10, 2, { allowEmpty: true });
/** Whole number in a range, kept as a string for the form. */
export const zWholeNumber = (min: number, max: number) =>
  z.string().trim().refine((v) => /^\d{1,6}$/.test(v) && Number(v) >= min && Number(v) <= max, `Enter a whole number from ${min} to ${max}`);
/** numeric(7,4) percentages. */
export const zPercent = (opts?: { allowEmpty?: boolean }) => zDecimal(3, 4, opts);

export const isDecimal = (v: unknown, intDigits = 16, decimals = 4) => typeof v === 'string' && decimalPattern(intDigits, decimals).test(v.trim());

/** Valid IANA timezone name. */
export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
