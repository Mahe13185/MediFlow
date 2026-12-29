// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  detectMimeFromMagicBytes,
  sanitizeDocumentFilename,
  sha256HexBytes,
  validateDocumentBytes,
} from '../../../supabase/functions/_shared/file-validation';

const VALID_PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF');
const VALID_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const VALID_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const FAKE_EXE = new TextEncoder().encode('MZ\x90\x00\x03\x00\x00\x00FAKE_EXE');
const FAKE_HTML = new TextEncoder().encode('<!doctype html><script>alert(1)</script>');

describe('Phase 11 document magic-byte validation', () => {
  it('accepts authentic PDF, JPEG, and PNG headers matching declared MIME', () => {
    expect(detectMimeFromMagicBytes(VALID_PDF)).toBe('application/pdf');
    expect(detectMimeFromMagicBytes(VALID_JPEG)).toBe('image/jpeg');
    expect(detectMimeFromMagicBytes(VALID_PNG)).toBe('image/png');

    expect(validateDocumentBytes({ bytes: VALID_PDF, declaredMime: 'application/pdf' }).ok).toBe(
      true,
    );
    expect(validateDocumentBytes({ bytes: VALID_JPEG, declaredMime: 'image/jpg' }).ok).toBe(true);
    expect(validateDocumentBytes({ bytes: VALID_PNG, declaredMime: 'image/png' }).ok).toBe(true);
  });

  it('rejects spoofed MIME types, disguised executables, empty files, and oversized payloads', () => {
    expect(validateDocumentBytes({ bytes: FAKE_EXE, declaredMime: 'application/pdf' }).ok).toBe(
      false,
    );
    expect(validateDocumentBytes({ bytes: FAKE_HTML, declaredMime: 'application/pdf' }).ok).toBe(
      false,
    );
    expect(validateDocumentBytes({ bytes: VALID_PNG, declaredMime: 'application/pdf' }).ok).toBe(
      false,
    );
    expect(
      validateDocumentBytes({ bytes: new Uint8Array([]), declaredMime: 'application/pdf' }).ok,
    ).toBe(false);
    expect(
      validateDocumentBytes({
        bytes: VALID_PDF,
        declaredMime: 'application/pdf',
        maxBytes: 10,
      }).ok,
    ).toBe(false);
  });

  it('sanitizes filenames against path traversal and computes SHA-256 checksums', async () => {
    expect(sanitizeDocumentFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeDocumentFilename('C:\\Windows\\report (1).pdf')).toBe('report_1_.pdf');
    expect(sanitizeDocumentFilename('..')).toBe('document');

    const hash = await sha256HexBytes(VALID_PDF);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });
});
