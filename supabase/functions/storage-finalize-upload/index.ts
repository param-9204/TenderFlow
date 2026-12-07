import { handle, json, HttpError, dbError, readJson, UUID_RE } from '../_shared/http.ts';
import { requireUser } from '../_shared/supabase.ts';
import { head, readPrefix, remove, sha256HexToBase64 } from '../_shared/s3.ts';

interface Body {
  version_id: string;
  sha256: string;
}

const PDF = [0x25, 0x50, 0x44, 0x46]; // %PDF
const ZIP = [0x50, 0x4b, 0x03, 0x04]; // PK\x03\x04
const ZIP_EMPTY = [0x50, 0x4b, 0x05, 0x06];
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]; // legacy .doc/.xls
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];

/** Magic bytes per allowed MIME type (list mirrors begin_document_upload's v_allowed). */
const SIGNATURES: Record<string, number[][]> = {
  'application/pdf': [PDF],
  'application/msword': [OLE],
  'application/vnd.ms-excel': [OLE],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': [ZIP],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': [ZIP],
  'application/zip': [ZIP, ZIP_EMPTY],
  'application/x-zip-compressed': [ZIP, ZIP_EMPTY],
  'image/png': [PNG],
  'image/jpeg': [JPEG],
};
const ALL_BINARY = Object.values(SIGNATURES).flat();

const startsWith = (bytes: Uint8Array, sig: number[]) => bytes.length >= sig.length && sig.every((b, i) => bytes[i] === b);

function contentMatchesType(mime: string, bytes: Uint8Array): boolean {
  if (mime === 'text/csv') {
    // No magic number: accept text only (no NUL bytes, not a known binary format).
    return bytes.length > 0 && !bytes.includes(0) && !ALL_BINARY.some((s) => startsWith(bytes, s));
  }
  const sigs = SIGNATURES[mime];
  return !!sigs && sigs.some((s) => startsWith(bytes, s));
}

Deno.serve(
  handle(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'POST only');
    const { client } = await requireUser(req);
    const b = await readJson<Body>(req);
    if (typeof b.version_id !== 'string' || !UUID_RE.test(b.version_id) || typeof b.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(b.sha256)) {
      throw new HttpError(400, 'version_id and sha256 are required');
    }

    const { data, error } = await client.rpc('get_pending_upload', { p_version_id: b.version_id });
    if (error) throw dbError('get_pending_upload', error);
    const pending = (data as { object_key: string; mime_type: string; size_bytes: number }[])[0];
    if (!pending) throw new HttpError(404, 'Pending upload not found');

    const obj = await head(pending.object_key);
    let reason: string | null = null;
    if (!obj) reason = 'missing';
    else if (obj.ContentLength !== Number(pending.size_bytes)) reason = 'size';
    else if ((obj.ContentType ?? '') !== pending.mime_type) reason = 'type';
    // Present when the store kept the signed x-amz-checksum-sha256 (AWS S3, recent MinIO).
    else if (obj.ChecksumSHA256 && obj.ChecksumSHA256 !== sha256HexToBase64(b.sha256)) reason = 'checksum';
    else {
      const prefix = await readPrefix(pending.object_key, 16, obj.ETag);
      if (!prefix || !contentMatchesType(pending.mime_type, prefix)) reason = 'content';
    }
    const matches = reason === null;

    if (!matches && obj) {
      console.error(`finalize ${b.version_id}: rejected (${reason})`);
      try {
        await remove(pending.object_key);
      } catch (e) {
        console.error('finalize remove:', e instanceof Error ? e.message : e);
      }
    }

    const { error: finErr } = await client.rpc('finalize_document_upload', {
      p_version_id: b.version_id,
      p_sha256: b.sha256,
      p_etag: obj?.ETag ?? null,
      p_s3_version_id: obj?.VersionId ?? null,
      p_ok: matches,
    });
    if (finErr) throw dbError('finalize_document_upload', finErr);
    if (!matches) {
      throw new HttpError(422, reason === 'content'
        ? 'File content does not match its type'
        : 'Uploaded file is missing or does not match the declared size/type');
    }

    return json(req, { status: 'UPLOADED' });
  }),
);
