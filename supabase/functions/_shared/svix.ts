// MediFlow Phase 8 — Svix HMAC-SHA256 Webhook Verification (Resend standard)
// Uses Web Crypto API (compatible with both Deno Edge Functions and Node.js 20+ tests).
// Implements raw-body verification, multi-signature matching, constant-time comparison,
// and ±300s timestamp replay protection.

export interface SvixVerifyResult {
  valid: boolean;
  reason?: string;
}

const DEFAULT_TOLERANCE_SECONDS = 300;

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifySvixSecret(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([sha256Hex(a), sha256Hex(b)]);
  return timingSafeEqualStr(ha, hb);
}

export async function computeSvixSignature(
  secret: string,
  svixId: string,
  svixTimestamp: string,
  rawBody: string,
): Promise<string> {
  const rawSecret = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret;
  const keyBytes = base64ToBytes(rawSecret);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes.buffer as ArrayBuffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signedPayload = `${svixId}.${svixTimestamp}.${rawBody}`;
  const sigBuffer = await crypto.subtle.sign(
    'HMAC',
    cryptoKey,
    new TextEncoder().encode(signedPayload),
  );
  return bytesToBase64(new Uint8Array(sigBuffer));
}

export async function verifySvixWebhook(params: {
  secret: string;
  rawBody: string;
  svixId: string | null;
  svixTimestamp: string | null;
  svixSignature: string | null;
  nowSeconds?: number;
  toleranceSeconds?: number;
}): Promise<SvixVerifyResult> {
  const {
    secret,
    rawBody,
    svixId,
    svixTimestamp,
    svixSignature,
    nowSeconds = Math.floor(Date.now() / 1000),
    toleranceSeconds = DEFAULT_TOLERANCE_SECONDS,
  } = params;

  if (!secret || !secret.trim()) {
    return { valid: false, reason: 'missing_signing_secret' };
  }
  if (!svixId?.trim() || !svixTimestamp?.trim() || !svixSignature?.trim()) {
    return { valid: false, reason: 'missing_svix_headers' };
  }
  if (!/^\d+$/.test(svixTimestamp.trim())) {
    return { valid: false, reason: 'invalid_timestamp_format' };
  }

  const ts = Number(svixTimestamp.trim());
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > toleranceSeconds) {
    return { valid: false, reason: 'timestamp_out_of_tolerance' };
  }

  let expectedBase64: string;
  try {
    expectedBase64 = await computeSvixSignature(
      secret.trim(),
      svixId.trim(),
      svixTimestamp.trim(),
      rawBody,
    );
  } catch {
    return { valid: false, reason: 'invalid_secret_format' };
  }

  const candidates = svixSignature
    .trim()
    .split(/\s+/)
    .map((part) => part.trim())
    .filter((part) => part.startsWith('v1,'))
    .map((part) => part.slice(3));

  if (candidates.length === 0) {
    return { valid: false, reason: 'no_v1_signature' };
  }

  const matched = candidates.some((candidate) => timingSafeEqualStr(candidate, expectedBase64));
  return matched ? { valid: true } : { valid: false, reason: 'signature_mismatch' };
}
