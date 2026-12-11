import { describe, expect, it } from 'vitest';
import { MAX_FILENAME_CHARS, asciiFilename, cleanFilename, contentDisposition, encodeRfc8187 } from './contentDisposition.ts';

const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;

/** Reads the filename* part back the way a browser does. */
const decodeStar = (header: string) => decodeURIComponent(/filename\*=UTF-8''([^;]+)$/.exec(header)![1]);

describe('contentDisposition', () => {
  const names = [
    'Annexure ‘J’ - Compliance_Sheet.docx',
    'Fee ₹2,500 – DD “copy”.pdf',
    'Résumé (final)!.pdf',
    'प्रस्ताव पत्र.docx',
    '提案書.xlsx',
    'emoji 📄 file.pdf',
    "O'Brien & Sons; v2.pdf",
    'plain.pdf',
  ];

  it.each(names)('is printable ASCII, so S3 accepts it: %s', (name) => {
    expect(contentDisposition('attachment', name)).toMatch(PRINTABLE_ASCII);
  });

  it.each(names)('keeps the exact name in filename*: %s', (name) => {
    expect(decodeStar(contentDisposition('inline', name))).toBe(name);
  });

  it('maps common punctuation in the ASCII fallback', () => {
    expect(contentDisposition('attachment', 'Annexure ‘J’ - Compliance_Sheet.docx')).toBe(
      "attachment; filename=\"Annexure 'J' - Compliance_Sheet.docx\"; filename*=UTF-8''Annexure%20%E2%80%98J%E2%80%99%20-%20Compliance_Sheet.docx",
    );
    expect(asciiFilename('Fee ₹2,500 – DD.pdf')).toBe('Fee Rs2,500 - DD.pdf');
    expect(asciiFilename('Résumé.pdf')).toBe('Resume.pdf');
  });

  it('falls back to a generic name, keeping the extension, when nothing Latin is left', () => {
    expect(asciiFilename('प्रस्ताव.docx')).toBe('file.docx');
    expect(asciiFilename('提案書')).toBe('file');
  });

  it('never lets a quote or backslash break out of the quoted value', () => {
    const header = contentDisposition('attachment', 'a"b\\c.pdf');
    expect(header.startsWith('attachment; filename="a_b_c.pdf"; ')).toBe(true);
  });

  it('encodes the RFC 8187 delimiter and other reserved characters', () => {
    expect(encodeRfc8187("it's (v2)*!")).toBe('it%27s%20%28v2%29%2A%21');
  });
});

describe('cleanFilename', () => {
  it('removes path and control characters and collapses whitespace', () => {
    expect(cleanFilename('../etc/pass\u0000wd\r\n  x.pdf')).toBe('_etc_pass wd x.pdf');
  });

  it('uses a generic name when empty', () => {
    expect(cleanFilename('')).toBe('file');
    expect(cleanFilename(null)).toBe('file');
    expect(cleanFilename('   ')).toBe('file');
  });

  it('shortens long names but keeps the extension', () => {
    const long = `${'a'.repeat(400)}.docx`;
    const out = cleanFilename(long);
    expect(Array.from(out)).toHaveLength(MAX_FILENAME_CHARS);
    expect(out.endsWith('.docx')).toBe(true);
  });

  it('does not split a character made of two UTF-16 units', () => {
    const out = cleanFilename('📄'.repeat(400));
    expect(Array.from(out)).toHaveLength(MAX_FILENAME_CHARS);
    expect(out).toBe('📄'.repeat(MAX_FILENAME_CHARS));
  });
});
