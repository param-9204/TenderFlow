import { handle, json, HttpError, dbError, readJson, UUID_RE } from '../_shared/http.ts';
import { requireUser } from '../_shared/supabase.ts';
import { maxBytes, presignPut, uploadTtl } from '../_shared/s3.ts';

interface Body {
  tender_id?: string;
  document_id?: string; // set to upload a new version of an existing document
  module_key?: string;
  category?: string;
  title?: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  /** Hex SHA-256 of the file; bound into the presigned PUT so S3 rejects any other body. */
  sha256: string;
}

const optUuid = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && UUID_RE.test(v));

Deno.serve(
  handle(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'POST only');
    const { client } = await requireUser(req);
    const b = await readJson<Body>(req);
    if (typeof b.filename !== 'string' || !b.filename || typeof b.mime_type !== 'string' || !b.mime_type) {
      throw new HttpError(400, 'filename, mime_type and size_bytes are required');
    }
    if (!Number.isSafeInteger(b.size_bytes) || b.size_bytes <= 0) throw new HttpError(400, 'size_bytes must be a positive integer');
    if (typeof b.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(b.sha256)) throw new HttpError(400, 'sha256 must be a hex SHA-256');
    if (!optUuid(b.tender_id) || !optUuid(b.document_id)) throw new HttpError(400, 'Invalid id');
    if (!b.document_id && (!b.tender_id || !b.category)) throw new HttpError(400, 'tender_id and category are required for a new document');

    // Permission, type and size checks + PENDING row happen in the database as the calling user.
    const { data, error } = await client.rpc('begin_document_upload', {
      p_tender_id: b.tender_id ?? null,
      p_document_id: b.document_id ?? null,
      p_module_key: b.module_key ?? 'documents',
      p_category: b.category ?? null,
      p_title: b.title ?? null,
      p_filename: b.filename,
      p_mime_type: b.mime_type,
      p_size_bytes: b.size_bytes,
      p_max_bytes: maxBytes(),
    });
    if (error) throw dbError('begin_document_upload', error);
    const row = (data as { version_id: string; document_id: string; object_key: string }[])[0];
    if (!row) throw new HttpError(500, 'Request failed');

    const url = await presignPut(row.object_key, b.mime_type, b.size_bytes, b.sha256);
    return json(req, { version_id: row.version_id, document_id: row.document_id, upload_url: url, expires_in: uploadTtl() });
  }),
);
