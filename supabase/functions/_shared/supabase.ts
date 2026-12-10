import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { HttpError, safeEqual } from './http.ts';

// New API keys (sb_publishable_ / sb_secret_). Hosted: injected as JSON dictionaries keyed by key name.
// Local CLI single-key setup: SUPABASE_PUBLISHABLE_KEY / SUPABASE_SECRET_KEY fallback.
function readKeys(dictVar: string, singleVar: string): Record<string, string> {
  const keys: Record<string, string> = {};
  const dict = Deno.env.get(dictVar);
  if (dict) {
    for (const [name, value] of Object.entries(JSON.parse(dict) as Record<string, unknown>)) {
      if (typeof value === 'string' && value) keys[name] = value;
    }
  }
  const single = Deno.env.get(singleVar);
  if (single) keys[singleVar] = single;
  return keys;
}

function readKey(dictVar: string, singleVar: string, name = 'default'): string {
  const keys = readKeys(dictVar, singleVar);
  const key = keys[name] ?? keys[singleVar];
  if (!key) throw new Error(`${dictVar} is not configured`);
  return key;
}

const url = Deno.env.get('SUPABASE_URL')!;
export const secretKey = () => readKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SECRET_KEY');
export const publishableKey = () => readKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_PUBLISHABLE_KEY');

/** Bypasses RLS (service_role). Server-side only. */
export function adminClient(): SupabaseClient {
  return createClient(url, secretKey(), { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Runs as the calling user: publishable key in apikey, user JWT in Authorization, so RLS and auth.uid() apply. */
export function userClient(req: Request): SupabaseClient {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) throw new HttpError(401, 'Missing authorization');
  return createClient(url, publishableKey(), {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function requireUser(req: Request): Promise<{ client: SupabaseClient; userId: string }> {
  const client = userClient(req);
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw new HttpError(401, 'Not authenticated');
  const { data: profile, error: profErr } = await client.from('profiles').select('is_active').eq('id', data.user.id).maybeSingle();
  if (profErr || !profile || !profile.is_active) {
    throw new HttpError(403, 'Your account has been deactivated by admin.');
  }
  return { client, userId: data.user.id };
}

/**
 * For service-to-service calls (e.g. scheduled cleanup): caller must send a secret key in `apikey`.
 * Accepts any configured secret key (rotation), compared in constant time without early exit.
 */
export async function requireSecretKey(req: Request): Promise<void> {
  const provided = req.headers.get('apikey') ?? '';
  const keys = Object.values(readKeys('SUPABASE_SECRET_KEYS', 'SUPABASE_SECRET_KEY'));
  let ok = false;
  for (const key of keys) {
    if (await safeEqual(provided, key)) ok = true;
  }
  if (!provided || !ok) throw new HttpError(401, 'Unauthorized');
}
