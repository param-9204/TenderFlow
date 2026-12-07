import { handle, json, HttpError, dbError, readJson, UUID_RE } from '../_shared/http.ts';
import { requireUser } from '../_shared/supabase.ts';
import { downloadTtl, presignGet } from '../_shared/s3.ts';

interface Row {
  version_id: string | null;
  object_key: string | null;
  filename: string | null;
  mime_type: string | null;
  /** Pins the URL to the finalized object version (needs bucket versioning). */
  s3_version_id?: string | null;
  allowed: boolean;
}

Deno.serve(
  handle(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'POST only');
    const { client } = await requireUser(req);
    const { version_ids, inline } = await readJson<{ version_ids: unknown; inline?: unknown }>(req);
    if (inline !== undefined && typeof inline !== 'boolean') throw new HttpError(400, 'inline must be true or false');
    if (!Array.isArray(version_ids) || version_ids.length === 0 || version_ids.length > 50) {
      throw new HttpError(400, 'version_ids must contain 1–50 ids');
    }
    if (!version_ids.every((id): id is string => typeof id === 'string' && UUID_RE.test(id))) {
      throw new HttpError(400, 'Invalid version id');
    }

    // Permission check + download audit per id, as the calling user. Keys come from the database only.
    const { data, error } = await client.rpc('authorize_document_downloads', { p_version_ids: version_ids });
    if (error) throw dbError('authorize_document_downloads', error);
    const rows = (data ?? []) as Row[];

    const results = await Promise.all(
      version_ids.map(async (id) => {
        const r = rows.find((x) => x.version_id === id);
        if (!r?.allowed || !r.object_key) return { version_id: id, allowed: false };
        const url = await presignGet(r.object_key, r.filename ?? 'file', r.mime_type ?? 'application/octet-stream', r.s3_version_id, inline === true);
        return { version_id: id, allowed: true, url };
      }),
    );
    return json(req, { results, expires_in: downloadTtl() });
  }),
);
