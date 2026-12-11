import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Keep in sync with Supabase Auth → Minimum password length and the bootstrap function. */
export const PASSWORD_MIN_LENGTH = 8;

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function errorMessage(e: unknown): string {
  if (!e) return 'Unknown error';
  if (typeof e === 'string') return e;
  if (typeof e === 'object' && 'message' in e && typeof (e as { message: unknown }).message === 'string') {
    const message = (e as { message: string }).message;
    // The browser's own text when a request never got an answer (offline, VPN/firewall, blocked by an extension, server unreachable).
    if (/failed to fetch|networkerror|load failed|network request failed/i.test(message)) {
      return 'Could not reach the server, so nothing was saved. Check your connection and try again.';
    }
    return message;
  }
  return 'Unexpected error';
}

export function isPermissionError(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code;
  return code === '42501' || code === 'PGRST301';
}

export function notSpecified<T>(v: T | null | undefined, fmt?: (v: T) => string): string {
  if (v === null || v === undefined || v === '') return 'Not specified';
  return fmt ? fmt(v) : String(v);
}
