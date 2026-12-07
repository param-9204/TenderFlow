import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand } from 'npm:@aws-sdk/client-s3@3';
import { getSignedUrl } from 'npm:@aws-sdk/s3-request-presigner@3';

const env = (k: string, d?: string) => {
  const v = Deno.env.get(k) ?? d;
  if (v === undefined) throw new Error(`${k} is not configured`);
  return v;
};
/** Trimmed value, or undefined when unset or blank. */
const opt = (k: string) => {
  const v = Deno.env.get(k)?.trim();
  return v ? v : undefined;
};

export const uploadTtl = () => Number(env('STORAGE_UPLOAD_URL_TTL_SECONDS', '300'));
export const downloadTtl = () => Number(env('STORAGE_DOWNLOAD_URL_TTL_SECONDS', '60'));
export const maxBytes = () => Number(env('STORAGE_MAX_FILE_SIZE_MB', '50')) * 1024 * 1024;

/**
 * Object store settings. S3 is used when all four S3_* values are set; otherwise MinIO when all MINIO_* values are set.
 * A half-configured provider is never used, so a missing secret cannot silently send files to the wrong store.
 *
 * MinIO: MINIO_ENDPOINT is a host name or IP (no scheme), with MINIO_PORT and MINIO_USE_SSL. Presigned URLs are signed for
 * the host the browser uses, so set MINIO_PUBLIC_URL (e.g. https://files.example.com) when the browser reaches MinIO by a
 * different address than this function does. Path-style addressing is always used for MinIO.
 */
interface StoreConfig {
  provider: 's3' | 'minio';
  bucket: string;
  region: string;
  forcePathStyle: boolean;
  accessKeyId: string;
  secretAccessKey: string;
  /** Endpoint this function calls (HEAD, ranged GET, DELETE). */
  endpoint: string;
  /** Endpoint presigned URLs are signed for (what the browser calls). */
  publicEndpoint: string;
}

/**
 * MinIO base URL. MINIO_ENDPOINT may be a host (`files.example.com`, `192.168.4.66`) or a full URL
 * (`https://files.example.com`). With a full URL its scheme and port win over MINIO_USE_SSL / MINIO_PORT.
 */
function minioUrl(endpoint: string, port: string | undefined, ssl: boolean): string {
  if (port && !/^\d{1,5}$/.test(port)) throw new Error('MINIO_PORT must be a number');
  if (/^https?:\/\//i.test(endpoint)) {
    let u: URL;
    try {
      u = new URL(endpoint);
    } catch {
      throw new Error('MINIO_ENDPOINT is not a valid URL');
    }
    if (u.pathname !== '/' || u.search) throw new Error('MINIO_ENDPOINT must be a scheme and host only, without a path');
    const scheme = u.protocol.replace(':', '');
    const p = u.port || (port && port !== (scheme === 'https' ? '443' : '80') ? port : '');
    return `${scheme}://${u.hostname}${p ? `:${p}` : ''}`;
  }
  if (endpoint.includes('/')) throw new Error('MINIO_ENDPOINT must be a host name, IP or URL without a path');
  const defaultPort = ssl ? '443' : '80';
  return `${ssl ? 'https' : 'http'}://${endpoint}${port && port !== defaultPort ? `:${port}` : ''}`;
}

function resolveConfig(): StoreConfig {
  const s3 = {
    endpoint: opt('S3_ENDPOINT'), bucket: opt('S3_BUCKET'), key: opt('S3_ACCESS_KEY_ID'), secret: opt('S3_SECRET_ACCESS_KEY'),
  };
  if (s3.endpoint && s3.bucket && s3.key && s3.secret) {
    return {
      provider: 's3', bucket: s3.bucket, region: opt('S3_REGION') ?? 'us-east-1',
      forcePathStyle: opt('S3_FORCE_PATH_STYLE') === 'true', accessKeyId: s3.key, secretAccessKey: s3.secret,
      endpoint: s3.endpoint, publicEndpoint: s3.endpoint,
    };
  }

  const m = {
    host: opt('MINIO_ENDPOINT'), bucket: opt('MINIO_BUCKET_NAME'), key: opt('MINIO_ACCESS_KEY'), secret: opt('MINIO_SECRET_KEY'),
  };
  if (m.host && m.bucket && m.key && m.secret) {
    const endpoint = minioUrl(m.host, opt('MINIO_PORT'), opt('MINIO_USE_SSL') === 'true');
    const publicUrl = opt('MINIO_PUBLIC_URL');
    if (publicUrl && !/^https?:\/\/[^\s/]+\/?$/i.test(publicUrl)) {
      throw new Error('MINIO_PUBLIC_URL must be a scheme and host only, e.g. https://files.example.com');
    }
    return {
      provider: 'minio', bucket: m.bucket, region: opt('MINIO_REGION') ?? 'us-east-1', forcePathStyle: true,
      accessKeyId: m.key, secretAccessKey: m.secret, endpoint, publicEndpoint: publicUrl?.replace(/\/$/, '') ?? endpoint,
    };
  }

  throw new Error('File storage is not configured: set S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY, '
    + 'or MINIO_ENDPOINT, MINIO_BUCKET_NAME, MINIO_ACCESS_KEY and MINIO_SECRET_KEY');
}

let config: StoreConfig | null = null;
let client: S3Client | null = null;
let signer: S3Client | null = null;

function cfg(): StoreConfig {
  if (!config) {
    config = resolveConfig();
    // Never log keys; the provider and endpoint help diagnose a wrong setup.
    console.log(`storage: using ${config.provider} at ${config.endpoint} (bucket ${config.bucket})`);
  }
  return config;
}

const makeClient = (c: StoreConfig, endpoint: string) => new S3Client({
  endpoint,
  region: c.region,
  forcePathStyle: c.forcePathStyle,
  credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey },
});

export const bucket = () => cfg().bucket;

/** Client for calls made by this function. */
export function s3(): S3Client {
  client ??= makeClient(cfg(), cfg().endpoint);
  return client;
}

/** Client used only to sign URLs for the browser (same credentials, public endpoint). */
function presigner(): S3Client {
  const c = cfg();
  if (c.publicEndpoint === c.endpoint) return s3();
  signer ??= makeClient(c, c.publicEndpoint);
  return signer;
}

/** Hex SHA-256 → base64, the encoding S3 uses for x-amz-checksum-sha256. */
export function sha256HexToBase64(hex: string): string {
  let bin = '';
  for (let i = 0; i < hex.length; i += 2) bin += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
  return btoa(bin);
}

/**
 * Presigned PUT bound to the declared size, type and SHA-256.
 * The presigner always marks content-type unsignable and hoists x-amz-* headers into the query string, where S3 does not
 * enforce the checksum. `signableHeaders` + `unhoistableHeaders` keep all three as signed request headers, so the client
 * must send exactly: Content-Type, Content-Length (the body) and x-amz-checksum-sha256. S3/MinIO rejects a body whose
 * SHA-256 differs from the signed header.
 */
export function presignPut(key: string, contentType: string, sizeBytes: number, sha256Hex: string) {
  return getSignedUrl(
    presigner(),
    new PutObjectCommand({
      Bucket: bucket(),
      Key: key,
      ContentType: contentType,
      ContentLength: sizeBytes,
      ChecksumSHA256: sha256HexToBase64(sha256Hex),
    }),
    {
      expiresIn: uploadTtl(),
      signableHeaders: new Set(['content-type', 'content-length', 'x-amz-checksum-sha256']),
      unhoistableHeaders: new Set(['x-amz-checksum-sha256']),
    },
  );
}

/** Types a browser can show inline without running script. Everything else is always served as an attachment. */
const INLINE_SAFE = new Set(['application/pdf', 'image/png', 'image/jpeg']);
export const canPreviewInline = (contentType: string) => INLINE_SAFE.has(contentType);

export function presignGet(key: string, filename: string, contentType: string, versionId?: string | null, inline = false) {
  const safe = filename.replace(/["\\\r\n]/g, '_');
  const disposition = inline && canPreviewInline(contentType) ? 'inline' : 'attachment';
  return getSignedUrl(
    presigner(),
    new GetObjectCommand({
      Bucket: bucket(),
      Key: key,
      VersionId: versionId || undefined,
      ResponseContentDisposition: `${disposition}; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      ResponseContentType: contentType,
    }),
    { expiresIn: downloadTtl() },
  );
}

/** HEAD with checksum mode on, so ChecksumSHA256 is returned when the object was stored with one. Null if missing. */
export async function head(key: string) {
  try {
    return await s3().send(new HeadObjectCommand({ Bucket: bucket(), Key: key, ChecksumMode: 'ENABLED' }));
  } catch (e) {
    const status = (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status !== 404) console.error('storage head:', e instanceof Error ? e.message : e);
    return null;
  }
}

/** First `n` bytes of the object (ranged GET), pinned to the HEAD's ETag so a concurrent overwrite fails. */
export async function readPrefix(key: string, n: number, etag?: string): Promise<Uint8Array | null> {
  try {
    const res = await s3().send(
      new GetObjectCommand({ Bucket: bucket(), Key: key, Range: `bytes=0-${n - 1}`, IfMatch: etag }),
    );
    return res.Body ? await res.Body.transformToByteArray() : null;
  } catch (e) {
    console.error('storage ranged get:', e instanceof Error ? e.message : e);
    return null;
  }
}

export function remove(key: string) {
  return s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
}
