/**
 * Content-Disposition values for presigned S3 / MinIO downloads (`response-content-disposition`).
 *
 * S3 sends this value back as a response header and rejects the request (400 InvalidArgument) when it is not
 * ISO-8859-1. Uploaded file names often are not: curly quotes from Word (‘J’), en dashes, ₹, accented or Hindi names.
 * So the value is built from two parts (RFC 6266 / RFC 8187):
 *   filename="…"          ASCII fallback for old clients: common punctuation mapped, anything else replaced with _
 *   filename*=UTF-8''…    the exact name, percent-encoded; every current browser uses this one
 * The whole value is printable ASCII, so S3 always accepts it and the user still gets the original name.
 *
 * Pure module (no Deno or npm imports) so it is unit-tested with the frontend suite.
 */

export type DispositionType = 'inline' | 'attachment';

/** Longest name kept, in characters. Keeps presigned URLs well under URL length limits even for non-Latin names. */
export const MAX_FILENAME_CHARS = 150;

const FALLBACK_NAME = 'file';

/** Control characters (line breaks, tabs, NUL…): treated as spaces. */
const CONTROL = /[\u0000-\u001f\u007f]/g;
/** Characters invalid in file names on common systems, or unsafe inside a quoted header value. */
const UNSAFE = /["\\/:*?<>|]/g;

/**
 * The name to offer: control and path characters removed, whitespace collapsed, and at most MAX_FILENAME_CHARS
 * characters with the extension kept. Never empty.
 */
export function cleanFilename(name: string | null | undefined): string {
  const cleaned = (name ?? '').normalize('NFC').replace(CONTROL, ' ').replace(UNSAFE, '_').replace(/\s+/g, ' ').trim();
  const chars = Array.from(cleaned.replace(/^\.+/, '')); // code points, so a surrogate pair is never split
  if (chars.length === 0) return FALLBACK_NAME;
  if (chars.length <= MAX_FILENAME_CHARS) return chars.join('');

  const dot = cleaned.lastIndexOf('.');
  const ext = dot > 0 ? Array.from(cleaned.slice(dot)) : [];
  if (ext.length === 0 || ext.length > 16) return chars.slice(0, MAX_FILENAME_CHARS).join('');
  const stem = chars.slice(0, chars.length - ext.length);
  return stem.slice(0, MAX_FILENAME_CHARS - ext.length).join('').trimEnd() + ext.join('');
}

/** Printable-ASCII version of a name, for the `filename="…"` fallback. */
export function asciiFilename(name: string): string {
  const ascii = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // drop accents: é → e
    .replace(/[\u2018\u2019\u201a\u201b\u2032\u00b4`]/g, "'")
    .replace(/[\u201c\u201d\u201e\u201f\u2033]/g, "'")
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u20b9/g, 'Rs')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\]/g, '_')
    .replace(/_+/g, '_')
    .trim();
  const ext = extensionOf(ascii);
  const stem = ascii.slice(0, ascii.length - ext.length);
  return /[a-z0-9]/i.test(stem) ? ascii : FALLBACK_NAME + ext;
}

/** RFC 8187 value-chars: percent-encode everything except unreserved characters (encodeURIComponent leaves '()*! alone). */
export function encodeRfc8187(value: string): string {
  return encodeURIComponent(value).replace(/['()*!]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** Full header value. Always printable ASCII, so S3 and MinIO accept it as response-content-disposition. */
export function contentDisposition(type: DispositionType, filename: string | null | undefined): string {
  const name = cleanFilename(filename);
  return `${type}; filename="${asciiFilename(name)}"; filename*=UTF-8''${encodeRfc8187(name)}`;
}

function extensionOf(name: string): string {
  const m = /\.[a-z0-9]{1,10}$/i.exec(name);
  return m ? m[0] : '';
}
