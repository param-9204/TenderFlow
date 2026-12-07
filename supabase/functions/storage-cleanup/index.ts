// Scheduled (pg_cron / external scheduler). Caller sends a secret key in `apikey`.
import { handle, json, HttpError, dbError } from '../_shared/http.ts';
import { adminClient, requireSecretKey } from '../_shared/supabase.ts';
import { remove } from '../_shared/s3.ts';

Deno.serve(
  handle(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'POST only');
    await requireSecretKey(req);
    const { data, error } = await adminClient().rpc('expire_pending_uploads');
    if (error) throw dbError('expire_pending_uploads', error);
    const rows = (data ?? []) as { version_id: string; object_key: string }[];
    let removed = 0;
    for (const r of rows) {
      try {
        await remove(r.object_key);
        removed++;
      } catch (e) {
        // Object may never have been uploaded.
        console.error(`cleanup remove ${r.version_id}:`, e instanceof Error ? e.message : e);
      }
    }
    return json(req, { expired: rows.length, removed });
  }),
);
