import { format, differenceInCalendarDays, differenceInHours } from 'date-fns';
import { TZDate } from '@date-fns/tz';

const DEFAULT_TZ = (import.meta.env.VITE_DEFAULT_TIMEZONE as string | undefined) ?? 'Asia/Kolkata';

export function fmtDateTime(iso: string | null | undefined, tz = DEFAULT_TZ): string {
  if (!iso) return 'Not specified';
  return format(new TZDate(iso, tz), 'dd MMM yyyy, HH:mm');
}

export function fmtDate(iso: string | null | undefined, tz = DEFAULT_TZ): string {
  if (!iso) return 'Not specified';
  return format(new TZDate(iso, tz), 'dd MMM yyyy');
}

/** Days remaining to a deadline, calculated in the tender timezone. Negative = overdue. */
export function daysRemaining(deadlineIso: string | null | undefined, tz = DEFAULT_TZ, now = new Date()): number | null {
  if (!deadlineIso) return null;
  return differenceInCalendarDays(new TZDate(deadlineIso, tz), new TZDate(now, tz));
}

export function deadlineLabel(deadlineIso: string | null | undefined, tz = DEFAULT_TZ, now = new Date()): string {
  if (!deadlineIso) return 'Not specified';
  const hours = differenceInHours(new Date(deadlineIso), now);
  if (hours < 0) return 'Passed';
  if (hours < 24) return `${hours}h left`;
  const d = daysRemaining(deadlineIso, tz, now)!;
  return `${d}d left`;
}

/** Converts a datetime-local input value in tz to UTC ISO. */
export function localInputToIso(value: string, tz = DEFAULT_TZ): string | null {
  if (!value) return null;
  const [date, time = '00:00'] = value.split('T');
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  // TZDate.toISOString() keeps the zone offset; normalise to UTC ("Z").
  return new Date(new TZDate(y, m - 1, d, hh, mm, tz).getTime()).toISOString();
}

export function isoToLocalInput(iso: string | null | undefined, tz = DEFAULT_TZ): string {
  if (!iso) return '';
  return format(new TZDate(iso, tz), "yyyy-MM-dd'T'HH:mm");
}
