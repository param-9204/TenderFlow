export const appOrigins = (Deno.env.get('APP_ORIGINS') ?? 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': appOrigins.includes(origin) ? origin : appOrigins[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  });
}

export function preflight(req: Request): Response | null {
  return req.method === 'OPTIONS' ? new Response('ok', { headers: corsHeaders(req) }) : null;
}

/** Error whose message is safe to show to the caller. Anything else becomes a generic 500. */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

interface DbError {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
}

/**
 * Maps a PostgREST/RPC error to a safe HttpError.
 * Passed through (intentional `raise exception` messages in our plpgsql):
 *   P0001 (no errcode), 22023 (invalid input), 42501 (permission) unless it is Postgres' own "permission denied for …".
 * Everything else is internal: logged, never returned.
 */
export function dbError(context: string, e: DbError, businessStatus = 400): HttpError {
  const msg = e.message ?? '';
  if (msg && (e.code === 'P0001' || e.code === '22023')) return new HttpError(businessStatus, msg);
  if (msg && e.code === '42501' && !/^permission denied for /i.test(msg)) return new HttpError(403, msg);
  console.error(`${context}:`, e.code ?? '', msg || e, e.details ?? '', e.hint ?? '');
  if (e.code === '42501') return new HttpError(403, 'You do not have permission to do this');
  if (e.code === '22P02') return new HttpError(400, 'Invalid input');
  return new HttpError(500, 'Request failed');
}

/** Internal failure (auth admin API, S3, config): log the detail, return a generic message. */
export function internalError(context: string, e: unknown, message = 'Request failed', status = 500): HttpError {
  console.error(`${context}:`, e instanceof Error ? e.message : e);
  return new HttpError(status, message);
}

/** Constant-time string compare that does not leak length: compares SHA-256 digests of both values. */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const x = new Uint8Array(ha);
  const y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export async function readJson<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function handle(fn: (req: Request) => Promise<Response>) {
  return async (req: Request) => {
    const pre = preflight(req);
    if (pre) return pre;
    try {
      return await fn(req);
    } catch (e) {
      if (e instanceof HttpError) return json(req, { error: e.message }, e.status);
      console.error(e instanceof Error ? (e.stack ?? e.message) : e);
      return json(req, { error: 'Internal error' }, 500);
    }
  };
}
