/**
 * Turns a failed S3 / MinIO response into a message a user can act on.
 * Both stores answer errors with an XML body: <Error><Code>…</Code><Message>…</Message></Error>.
 */

export interface StorageErrorInfo {
  status: number;
  code: string | null;
  message: string | null;
}

/** Thrown when the object store refuses a file request. `userMessage` is safe to show; details go to the console. */
export class StorageError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly detail: string | null;

  constructor(info: StorageErrorInfo) {
    super(storageErrorMessage(info));
    this.name = 'StorageError';
    this.status = info.status;
    this.code = info.code;
    this.detail = info.message;
  }
}

/** <Code> and <Message> from an S3 error body. Missing or unparsable parts are null. */
export function parseStorageErrorXml(body: string): Pick<StorageErrorInfo, 'code' | 'message'> {
  const tag = (name: string) => {
    const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(body);
    return m ? decodeXml(m[1].trim()) || null : null;
  };
  return { code: tag('Code'), message: tag('Message') };
}

export function storageErrorMessage({ status, code, message }: StorageErrorInfo): string {
  const detail = (message ?? '').toLowerCase();
  if (code === 'AccessDenied' && detail.includes('expired')) return 'The link to this file expired. Try again.';
  if (code === 'AccessDenied' && detail.includes('not yet valid')) {
    return "This computer's clock looks wrong, so the file link was refused. Correct the date and time, then try again.";
  }
  if (code === 'RequestTimeTooSkewed') {
    return "This computer's clock looks wrong, so the file link was refused. Correct the date and time, then try again.";
  }
  if (code === 'NoSuchKey' || code === 'NoSuchVersion' || status === 404) {
    return 'This file is missing from storage. Upload it again, or ask an admin to check the storage bucket.';
  }
  if (code === 'AccessDenied' || code === 'SignatureDoesNotMatch' || code === 'InvalidAccessKeyId' || status === 403) {
    return 'File storage refused the request. Ask an admin to check the storage settings.';
  }
  if (code === 'SlowDown' || status === 503) return 'File storage is busy. Wait a moment and try again.';
  return `Could not load the file (${[status, code].filter(Boolean).join(' ')}). Try again; if it keeps happening, tell an admin.`;
}

/** Reads a failed response and returns the error to throw. Never throws itself. */
export async function storageErrorFromResponse(res: Response): Promise<StorageError> {
  let parsed: Pick<StorageErrorInfo, 'code' | 'message'> = { code: null, message: null };
  try {
    parsed = parseStorageErrorXml(await res.text());
  } catch {
    // Body unreadable (network cut, opaque response): fall back to the status.
  }
  const error = new StorageError({ status: res.status, ...parsed });
  console.error('File storage error', { status: error.status, code: error.code, detail: error.detail });
  return error;
}

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}
