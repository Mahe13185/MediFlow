// MediFlow Phase 8 — Notification Dispatch Edge Function
// Deployed with verify_jwt = false ONLY so pg_cron can invoke it using X-Cron-Secret.
// Authentication is strictly enforced in code:
//   - Accepts constant-time SHA-256 verified X-Cron-Secret matching CRON_DISPATCH_SECRET, OR
//   - Accepts verified active Admin Supabase JWT (checked authoritatively in public.profiles).
// Fails closed if credentials are missing or invalid.
//
// Zero secrets or PHI are logged or returned in HTTP responses.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { buildCorsHeaders } from '../_shared/cors.ts';
import { renderEmailTemplate } from '../_shared/email-templates.ts';
import { verifySvixSecret } from '../_shared/svix.ts';

const DEFAULT_RESEND_URL = 'https://api.resend.com/emails';
const DEFAULT_BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const EMAIL_TIMEOUT_MS = 10_000;

interface ClaimedNotification {
  id: string;
  idempotency_key: string;
  template_key: string;
  recipient_email: string;
  patient_id: string | null;
  appointment_id: string | null;
  payload: Record<string, unknown>;
  scheduled_for: string;
  attempt_count: number;
  max_attempts: number;
  lock_token: string;
  lease_expires_at: string;
}

function resolveResendEndpoint(overrideUrl: string | undefined): string {
  if (!overrideUrl || !overrideUrl.trim()) return DEFAULT_RESEND_URL;
  try {
    const parsed = new URL(overrideUrl.trim());
    // Allow endpoint override ONLY for local loopback test servers.
    if (
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === 'localhost' ||
      parsed.hostname === 'host.docker.internal'
    ) {
      return parsed.toString();
    }
    return DEFAULT_RESEND_URL;
  } catch {
    return DEFAULT_RESEND_URL;
  }
}

function isPermanentHttpStatus(status: number): boolean {
  // 429 is rate limiting (transient); 5xx are server failures (transient).
  if (status === 429 || status >= 500) return false;
  return status >= 400 && status < 500;
}

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(
    req,
    'authorization, x-client-info, apikey, content-type, x-cron-secret',
  );
  const jsonResponse = (body: Record<string, unknown>, status = 200): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const emailProviderPref = (Deno.env.get('EMAIL_PROVIDER') ?? '').trim().toLowerCase();
  const brevoApiKey = Deno.env.get('BREVO_API_KEY')?.trim();
  const brevoSenderEmail = Deno.env.get('BREVO_SENDER_EMAIL')?.trim();
  const brevoSenderName = Deno.env.get('BREVO_SENDER_NAME')?.trim() || 'MediFlow';
  const resendApiKey = Deno.env.get('RESEND_API_KEY')?.trim();
  const resendFromEmail =
    Deno.env.get('RESEND_FROM_EMAIL') ?? 'MediFlow Hospital <notifications@mediflow.invalid>';
  const resendEndpoint = resolveResendEndpoint(Deno.env.get('RESEND_API_URL'));
  const cronSecret = Deno.env.get('CRON_DISPATCH_SECRET');
  const siteUrl = Deno.env.get('SITE_URL') ?? 'http://localhost:5173';

  const useBrevo =
    emailProviderPref === 'brevo' ||
    (emailProviderPref !== 'resend' && Boolean(brevoApiKey && brevoSenderEmail));

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Dispatch service is misconfigured.' }, 503);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Authenticate caller (dedicated cron secret OR active Admin JWT)
  let authorized = false;
  const providedCronSecret = req.headers.get('X-Cron-Secret')?.trim();
  const authHeader = req.headers.get('Authorization')?.trim();

  if (providedCronSecret) {
    if (!cronSecret || !cronSecret.trim()) {
      return jsonResponse({ error: 'Cron dispatch secret is not configured.' }, 503);
    }
    authorized = await verifySvixSecret(providedCronSecret, cronSecret.trim());
  } else if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (cronSecret && cronSecret.trim() && (await verifySvixSecret(token, cronSecret.trim()))) {
      authorized = true;
    } else {
      const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
      if (!userErr && userData?.user) {
        const { data: profile } = await supabaseAdmin
          .from('profiles')
          .select('role, is_active')
          .eq('id', userData.user.id)
          .maybeSingle();
        if (profile && profile.is_active === true && profile.role === 'admin') {
          authorized = true;
        }
      }
    }
  }

  if (!authorized) {
    return jsonResponse({ error: 'Unauthorized dispatch request.' }, 401);
  }

  if (useBrevo) {
    if (!brevoApiKey || !brevoSenderEmail) {
      return jsonResponse({ error: 'Brevo email credentials are not configured.' }, 503);
    }
  } else if (!resendApiKey) {
    return jsonResponse({ error: 'Email provider credentials are not configured.' }, 503);
  }

  // 2. Parse bounded batch size & lease duration
  let batchSize = 10;
  let leaseSeconds = 300;
  try {
    const bodyText = await req.text();
    if (bodyText.trim().length > 0) {
      const parsed = JSON.parse(bodyText) as { batch_size?: unknown; lease_seconds?: unknown };
      if (typeof parsed.batch_size === 'number' && Number.isFinite(parsed.batch_size)) {
        batchSize = Math.min(Math.max(Math.trunc(parsed.batch_size), 1), 50);
      }
      if (typeof parsed.lease_seconds === 'number' && Number.isFinite(parsed.lease_seconds)) {
        leaseSeconds = Math.min(Math.max(Math.trunc(parsed.lease_seconds), 30), 1800);
      }
    }
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  // 3. Atomically recover expired leases & claim due rows (FOR UPDATE SKIP LOCKED)
  const { data: claimedRows, error: claimErr } = await supabaseAdmin.rpc(
    'claim_pending_notifications',
    {
      p_batch_size: batchSize,
      p_lease_seconds: leaseSeconds,
    },
  );

  if (claimErr) {
    console.error('[dispatch-notifications] claim failed:', claimErr.code ?? 'db_error');
    return jsonResponse({ error: 'Failed to claim notifications for dispatch.' }, 500);
  }

  const rows = (claimedRows ?? []) as ClaimedNotification[];
  const summary = {
    claimed: rows.length,
    sent: 0,
    retried: 0,
    permanently_failed: 0,
    suppressed: 0,
    stale_fenced: 0,
  };

  for (const row of rows) {
    // 4. Double-check reminder suppression immediately before calling provider
    const { data: recheckData, error: recheckErr } = await supabaseAdmin.rpc(
      'recheck_notification_before_send',
      {
        p_id: row.id,
        p_lock_token: row.lock_token,
      },
    );

    const recheck = (recheckData ?? { send: false }) as { send?: boolean; reason?: string };
    if (recheckErr || recheck.send !== true) {
      if (recheck.reason === 'stale_or_missing_lock') {
        summary.stale_fenced += 1;
      } else {
        summary.suppressed += 1;
      }
      continue;
    }

    const rendered = renderEmailTemplate(row.template_key, row.payload ?? {}, siteUrl);

    try {
      const response = useBrevo
        ? await fetch(DEFAULT_BREVO_URL, {
            method: 'POST',
            headers: {
              'api-key': brevoApiKey!,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({
              sender: { name: brevoSenderName, email: brevoSenderEmail! },
              to: [{ email: row.recipient_email }],
              subject: rendered.subject,
              htmlContent: rendered.html,
              textContent: rendered.text,
              tags: [row.template_key, Deno.env.get('APP_ENV') ?? 'local'],
            }),
            signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
          })
        : await fetch(resendEndpoint, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${resendApiKey!}`,
              'Content-Type': 'application/json',
              'Idempotency-Key': row.idempotency_key,
            },
            body: JSON.stringify({
              from: resendFromEmail,
              to: [row.recipient_email],
              subject: rendered.subject,
              html: rendered.html,
              text: rendered.text,
              tags: [
                { name: 'template', value: row.template_key },
                { name: 'env', value: Deno.env.get('APP_ENV') ?? 'local' },
              ],
            }),
            signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
          });

      const respText = await response.text();
      let providerId = '';
      if (respText.trim().length > 0) {
        try {
          const parsed = JSON.parse(respText) as {
            id?: unknown;
            messageId?: unknown;
            message?: unknown;
            name?: unknown;
          };
          if (typeof parsed.id === 'string') providerId = parsed.id;
          else if (typeof parsed.messageId === 'string') providerId = parsed.messageId;
        } catch {
          // Ignore non-JSON bodies safely
        }
      }

      if (response.ok && providerId) {
        const { data: markedSent, error: sentErr } = await supabaseAdmin.rpc(
          'mark_notification_sent',
          {
            p_id: row.id,
            p_lock_token: row.lock_token,
            p_provider_message_id: providerId,
          },
        );
        if (sentErr || markedSent !== true) {
          summary.stale_fenced += 1;
        } else {
          summary.sent += 1;
        }
      } else {
        const permanent = response.ok ? false : isPermanentHttpStatus(response.status);
        const safeError = response.ok
          ? 'Email provider returned 2xx without message id.'
          : response.status === 401
            ? 'Email provider authentication failed (HTTP 401).'
            : response.status === 403
              ? 'Email provider rejected sender/recipient policy (HTTP 403 — verify sender domain or allowed recipient).'
              : `Email provider rejected request (HTTP ${response.status}).`;

        const { data: failResult } = await supabaseAdmin.rpc('mark_notification_failed', {
          p_id: row.id,
          p_lock_token: row.lock_token,
          p_error: safeError,
          p_is_permanent: permanent,
        });
        const status = (failResult as { status?: string; updated?: boolean } | null)?.status;
        if ((failResult as { updated?: boolean } | null)?.updated !== true) {
          summary.stale_fenced += 1;
        } else if (status === 'permanently_failed') {
          summary.permanently_failed += 1;
        } else {
          summary.retried += 1;
        }
      }
    } catch (err) {
      const errName = err instanceof Error ? err.name : 'network_error';
      const safeMsg =
        errName === 'TimeoutError' || errName === 'AbortError'
          ? 'Email provider request timed out.'
          : 'Email provider network request failed.';

      const { data: failResult } = await supabaseAdmin.rpc('mark_notification_failed', {
        p_id: row.id,
        p_lock_token: row.lock_token,
        p_error: safeMsg,
        p_is_permanent: false,
      });
      const status = (failResult as { status?: string; updated?: boolean } | null)?.status;
      if ((failResult as { updated?: boolean } | null)?.updated !== true) {
        summary.stale_fenced += 1;
      } else if (status === 'permanently_failed') {
        summary.permanently_failed += 1;
      } else {
        summary.retried += 1;
      }
    }
  }

  return jsonResponse(summary, 200);
});
