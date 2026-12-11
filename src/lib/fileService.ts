import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { invokeFunction } from '@/lib/supabase';
import { storageErrorFromResponse } from './storageError';

export const ALLOWED_MIME = [
  'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'image/jpeg', 'image/png',
  'application/zip', 'application/x-zip-compressed', 'text/csv',
];
export const MAX_FILE_MB = 50;

/** SHA-256 as hex (sent to our functions) and base64 (the x-amz-checksum-sha256 header S3 verifies). */
export async function sha256(file: Blob): Promise<{ hex: string; base64: string }> {
  const data = new Uint8Array(await file.arrayBuffer());
  // crypto.subtle only exists on secure origins (https or localhost). On plain http (e.g. a LAN IP) use the JS fallback.
  const bytes = globalThis.crypto?.subtle
    ? new Uint8Array(await crypto.subtle.digest('SHA-256', data))
    : sha256Fallback(data);
  return {
    hex: Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(''),
    base64: btoa(String.fromCharCode(...bytes)),
  };
}

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
  0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
  0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** Plain-JS SHA-256 for non-secure origins where crypto.subtle is unavailable. */
function sha256Fallback(msg: Uint8Array): Uint8Array {
  const len = msg.length;
  const padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
  padded.set(msg);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(len / 0x20000000));
  view.setUint32(padded.length - 4, (len << 3) >>> 0);

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) outView.setUint32(i * 4, h[i]);
  return out;
}

export interface UploadTarget {
  tenderId?: string;
  documentId?: string; // new version of an existing document
  moduleKey?: string;
  category?: string;
  title?: string;
}

/**
 * Free ngrok tunnels put a "You are about to visit…" page in front of browser requests. Requests that send this header
 * skip it. Only added for ngrok addresses: elsewhere it would just add a CORS preflight.
 */
const NGROK_SKIP = { 'ngrok-skip-browser-warning': '1' };
const isNgrok = (url: string) => {
  try {
    return /\.ngrok(-free)?\.(app|dev|io)$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
};

/** File name from the presigned URL's response-content-disposition (set by the storage function). */
function filenameFromUrl(url: string): string {
  try {
    const cd = new URL(url).searchParams.get('response-content-disposition') ?? '';
    const star = /filename\*=UTF-8''([^;]+)/i.exec(cd);
    if (star) return decodeURIComponent(star[1]);
    const plain = /filename="([^"]+)"/i.exec(cd);
    if (plain) return plain[1];
  } catch {
    // fall through
  }
  return 'download';
}

/** Loads a file through ngrok with the skip header (direct links would show ngrok's warning page instead). */
async function fetchBlob(url: string): Promise<Blob> {
  const res = await fetch(url, { headers: NGROK_SKIP });
  if (!res.ok) throw await storageErrorFromResponse(res);
  return res.blob();
}

export function validateFile(file: File): string | null {
  if (!ALLOWED_MIME.includes(file.type)) return `File type ${file.type || 'unknown'} is not allowed`;
  if (file.size === 0) return 'File is empty';
  if (file.size > MAX_FILE_MB * 1024 * 1024) return `File is larger than ${MAX_FILE_MB} MB`;
  return null;
}

/**
 * Upload: hash → presigned PUT bound to size/type/SHA-256 → upload directly to S3/MinIO → finalize
 * (server re-checks size, type, checksum and magic bytes). Headers must match the signed ones exactly.
 */
export async function uploadFile(file: File, target: UploadTarget): Promise<{ versionId: string; documentId: string }> {
  const err = validateFile(file);
  if (err) throw new Error(err);
  const hash = await sha256(file);
  const init = await invokeFunction<{ version_id: string; document_id: string; upload_url: string }>('storage-upload-url', {
    tender_id: target.tenderId,
    document_id: target.documentId,
    module_key: target.moduleKey,
    category: target.category,
    title: target.title,
    filename: file.name,
    mime_type: file.type,
    size_bytes: file.size,
    sha256: hash.hex,
  });
  // Content-Length is set by the browser from the Blob body and is signed to file.size.
  const put = await fetch(init.upload_url, {
    method: 'PUT',
    body: file,
    headers: { 'Content-Type': file.type, 'x-amz-checksum-sha256': hash.base64, ...(isNgrok(init.upload_url) ? NGROK_SKIP : {}) },
  });
  if (!put.ok) throw new Error(put.status === 400 || put.status === 403 ? 'Upload rejected by storage: the file changed or the link expired. Try again.' : `Upload failed (${put.status})`);
  await invokeFunction('storage-finalize-upload', { version_id: init.version_id, sha256: hash.hex });
  return { versionId: init.version_id, documentId: init.document_id };
}

interface DownloadResult {
  version_id: string;
  allowed: boolean;
  url?: string;
}

export async function getDownloadUrls(versionIds: string[], inline = false): Promise<DownloadResult[]> {
  const { results } = await invokeFunction<{ results: DownloadResult[] }>('storage-download-url', { version_ids: versionIds, inline });
  return results;
}

/** Types the browser can show in the preview (served inline by the storage function). Others are download-only. */
const PREVIEWABLE = ['application/pdf', 'image/png', 'image/jpeg'];
export const canPreview = (mime: string | null | undefined) => !!mime && PREVIEWABLE.includes(mime);

/** App route of the full-page file viewer (renders Word, Excel, CSV and ZIP in the browser; PDFs and images too). */
export const fileViewerPath = (versionId: string) => `${import.meta.env.BASE_URL}files/${encodeURIComponent(versionId)}`;

/** Opens the file viewer in a new tab. Call from a click handler so pop-up blockers allow it. */
export function openFileInNewTab(versionId: string): void {
  window.open(fileViewerPath(versionId), '_blank', 'noopener,noreferrer');
}

/** The file's bytes, for viewers that render in the browser. Nothing leaves the browser; the link is used once. */
export async function fetchFileBlob(versionId: string): Promise<Blob> {
  const url = await getDownloadUrl(versionId, true);
  const res = await fetch(url, isNgrok(url) ? { headers: NGROK_SKIP } : undefined);
  if (!res.ok) throw await storageErrorFromResponse(res);
  return res.blob();
}

export async function getDownloadUrl(versionId: string, inline = false): Promise<string> {
  const [r] = await getDownloadUrls([versionId], inline);
  if (!r?.allowed || !r.url) throw new Error('You do not have access to this file');
  return r.url;
}

export async function downloadFile(versionId: string): Promise<void> {
  const url = await getDownloadUrl(versionId);
  const a = document.createElement('a');
  a.rel = 'noopener';
  if (isNgrok(url)) {
    const objectUrl = URL.createObjectURL(await fetchBlob(url));
    a.href = objectUrl;
    a.download = filenameFromUrl(url);
    a.click();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    return;
  }
  a.href = url;
  a.click();
}

/**
 * URL for the preview. Fetched once per opened version: the viewer loads the file straight away, so the short link
 * expiring afterwards does not matter, and refetching would reload the viewer. Never persisted.
 * Through ngrok the file is loaded with the skip header and shown from memory (an object URL, released on close).
 */
export function useFileUrl(versionId: string | null | undefined) {
  const q = useQuery({
    queryKey: ['file-url', versionId],
    enabled: !!versionId,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const url = await getDownloadUrl(versionId!, true);
      return isNgrok(url) ? { url: URL.createObjectURL(await fetchBlob(url)), local: true } : { url, local: false };
    },
  });
  const data = q.data;
  React.useEffect(() => () => {
    if (data?.local) URL.revokeObjectURL(data.url);
  }, [data]);
  return React.useMemo(() => ({ url: data?.url, isLoading: q.isLoading, error: q.error }), [data, q.isLoading, q.error]);
}
