// MediFlow Phase 12 — Origin-Allowlisted CORS Helper for Edge Functions
// Replaces wildcard Access-Control-Allow-Origin: * with explicit allowlist matching.
// Reads SITE_URL and optional comma-separated ALLOWED_ORIGINS at runtime.

const DEFAULT_LOCAL_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
];

function getAllowedOrigins(): Set<string> {
  const allowed = new Set<string>(DEFAULT_LOCAL_ORIGINS);
  const siteUrl = Deno.env.get('SITE_URL')?.trim();
  if (siteUrl) {
    try {
      allowed.add(new URL(siteUrl).origin);
    } catch {
      // Ignore malformed SITE_URL safely
    }
  }
  const extra = Deno.env.get('ALLOWED_ORIGINS')?.trim();
  if (extra) {
    for (const part of extra.split(',')) {
      const candidate = part.trim();
      if (!candidate) continue;
      try {
        allowed.add(new URL(candidate).origin);
      } catch {
        // Ignore malformed entry safely
      }
    }
  }
  return allowed;
}

export function buildCorsHeaders(
  req: Request,
  extraAllowHeaders = 'authorization, x-client-info, apikey, content-type',
): Record<string, string> {
  const origin = req.headers.get('Origin')?.trim() ?? '';
  const allowed = getAllowedOrigins();
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': extraAllowHeaders,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (origin && allowed.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  } else if (!origin) {
    // Non-browser server-to-server requests (curl / pg_cron) have no Origin header.
    const siteOrigin = Deno.env.get('SITE_URL')?.trim() || 'http://localhost:5173';
    headers['Access-Control-Allow-Origin'] = siteOrigin;
  }
  return headers;
}
