import { describe, expect, it, vi } from 'vitest';
import { StorageError, parseStorageErrorXml, storageErrorFromResponse, storageErrorMessage } from './storageError';

const xml = (code: string, message: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<Error><Code>${code}</Code><Message>${message}</Message><RequestId>X</RequestId></Error>`;

describe('parseStorageErrorXml', () => {
  it('reads code and message', () => {
    expect(parseStorageErrorXml(xml('InvalidArgument', 'Header value cannot be represented using ISO-8859-1.'))).toEqual({
      code: 'InvalidArgument',
      message: 'Header value cannot be represented using ISO-8859-1.',
    });
  });

  it('decodes XML entities', () => {
    expect(parseStorageErrorXml(xml('X', 'a &amp; b &lt;c&gt;')).message).toBe('a & b <c>');
  });

  it('returns nulls for a body that is not an S3 error', () => {
    expect(parseStorageErrorXml('<html>Bad gateway</html>')).toEqual({ code: null, message: null });
    expect(parseStorageErrorXml('')).toEqual({ code: null, message: null });
  });
});

describe('storageErrorMessage', () => {
  it.each([
    [{ status: 403, code: 'AccessDenied', message: 'Request has expired' }, /expired/],
    [{ status: 403, code: 'AccessDenied', message: 'Request is not yet valid' }, /clock/],
    [{ status: 403, code: 'RequestTimeTooSkewed', message: null }, /clock/],
    [{ status: 404, code: 'NoSuchKey', message: null }, /missing from storage/],
    [{ status: 403, code: 'SignatureDoesNotMatch', message: null }, /storage settings/],
    [{ status: 503, code: 'SlowDown', message: null }, /busy/],
    [{ status: 400, code: 'InvalidArgument', message: 'x' }, /\(400 InvalidArgument\)/],
    [{ status: 500, code: null, message: null }, /\(500\)/],
  ])('%o', (info, expected) => {
    expect(storageErrorMessage(info)).toMatch(expected);
  });
});

describe('storageErrorFromResponse', () => {
  it('builds a StorageError from the response body', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const err = await storageErrorFromResponse(new Response(xml('NoSuchKey', 'The specified key does not exist.'), { status: 404 }));
    expect(err).toBeInstanceOf(StorageError);
    expect(err.status).toBe(404);
    expect(err.code).toBe('NoSuchKey');
    expect(err.message).toMatch(/missing from storage/);
    spy.mockRestore();
  });
});
