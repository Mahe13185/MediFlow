// MediFlow Phase 11 — Server-side Document File Validation Helper
// Compatible with both Deno Edge Functions and Node.js Vitest unit tests.
//
// IMPORTANT SECURITY LIMITATION:
//   MIME-type and magic-byte validation confirm file header format only.
//   They DO NOT constitute malware/virus/active-content scanning (e.g., malicious PDF JS).
//   Production deployment should evaluate dedicated asynchronous malware scanning before launch.

export const ALLOWED_DOCUMENT_MIMES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export type AllowedDocumentMime = (typeof ALLOWED_DOCUMENT_MIMES)[number];

export const DEFAULT_MAX_DOCUMENT_BYTES = 10 * 1024 * 1024; // 10 MiB

export function detectMimeFromMagicBytes(bytes: Uint8Array): AllowedDocumentMime | null {
  if (bytes.length < 8) return null;

  // PDF: "%PDF-" (0x25 0x50 0x44 0x46 0x2D)
  if (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return 'application/pdf';
  }

  // JPEG: 0xFF 0xD8 0xFF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 0x89 0x50 0x4E 0x47 0x0D 0x0A 0x1A 0x0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  return null;
}

export function sanitizeDocumentFilename(rawName: string): string {
  const base = rawName.split(/[/\\]/).pop() ?? 'document';
  const cleaned = base
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .slice(0, 140);
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return 'document';
  }
  return cleaned;
}

export function normalizeDeclaredMime(mime: string): string {
  const lowered = mime.trim().toLowerCase();
  if (lowered === 'image/jpg') return 'image/jpeg';
  return lowered;
}

export function validateDocumentBytes(params: {
  bytes: Uint8Array;
  declaredMime: string;
  maxBytes?: number;
}): { ok: true; detectedMime: AllowedDocumentMime } | { ok: false; error: string } {
  const { bytes, declaredMime, maxBytes = DEFAULT_MAX_DOCUMENT_BYTES } = params;

  if (bytes.byteLength <= 0) {
    return { ok: false, error: 'File is empty.' };
  }
  if (bytes.byteLength > maxBytes) {
    return {
      ok: false,
      error: `File exceeds the maximum allowed size (${Math.floor(maxBytes / (1024 * 1024))} MB).`,
    };
  }

  const normalized = normalizeDeclaredMime(declaredMime);
  if (!ALLOWED_DOCUMENT_MIMES.includes(normalized as AllowedDocumentMime)) {
    return {
      ok: false,
      error: 'Unsupported file type. Allowed formats: PDF, JPG, JPEG, and PNG.',
    };
  }

  const detected = detectMimeFromMagicBytes(bytes);
  if (!detected) {
    return {
      ok: false,
      error: 'File content does not match a valid PDF, JPEG, or PNG header.',
    };
  }

  if (detected !== normalized) {
    return {
      ok: false,
      error: 'Declared file type does not match the actual file content.',
    };
  }

  return { ok: true, detectedMime: detected };
}

export async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
