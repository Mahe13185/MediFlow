// MediFlow Phase 8 — Resend Webhook Edge Function
// Deployed with verify_jwt = false ONLY because Resend calls this endpoint directly.
// Security:
//   - Raw request body is verified using Svix HMAC-SHA256 before JSON parsing.
//   - Rejects missing/invalid signatures and timestamps outside ±300 seconds.
//   - Idempotent deduplication by svix-id in public.notification_webhook_events.
//   - Monotonic status updates prevent out-of-order/stale events from overwriting newer states.
//   - Zero PHI or signing secrets are logged or returned.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { verifySvixWebhook } from '../_shared/svix.ts';

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const webhookSecret = Deno.env.get('RESEND_WEBHOOK_SECRET');

  if (!supabaseUrl || !serviceRoleKey || !webhookSecret || !webhookSecret.trim()) {
    return jsonResponse({ error: 'Webhook handler is not configured.' }, 503);
  }

  // Read raw body BEFORE parsing JSON so HMAC verification covers the exact wire bytes.
  const rawBody = await req.text();
  const svixId = req.headers.get('svix-id');
  const svixTimestamp = req.headers.get('svix-timestamp');
  const svixSignature = req.headers.get('svix-signature');

  const verifyResult = await verifySvixWebhook({
    secret: webhookSecret,
    rawBody,
    svixId,
    svixTimestamp,
    svixSignature,
  });

  if (!verifyResult.valid) {
    return jsonResponse({ error: 'Invalid webhook signature.' }, 401);
  }

  let payload: {
    type?: unknown;
    created_at?: unknown;
    data?: {
      email_id?: unknown;
      id?: unknown;
      bounce?: { message?: unknown };
      reason?: unknown;
    };
  };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
  }

  const eventType = typeof payload.type === 'string' ? payload.type.trim().toLowerCase() : '';
  const providerMessageId =
    typeof payload.data?.email_id === 'string'
      ? payload.data.email_id.trim()
      : typeof payload.data?.id === 'string'
        ? payload.data.id.trim()
        : '';

  if (!eventType || !providerMessageId) {
    return jsonResponse({ error: 'Missing required event type or message id.' }, 400);
  }

  const eventAt =
    typeof payload.created_at === 'string' && !Number.isNaN(Date.parse(payload.created_at))
      ? payload.created_at
      : new Date().toISOString();

  // Keep error summary sanitized (status/category only; never log raw recipient email or payload).
  const safeError =
    eventType === 'email.bounced'
      ? 'Email bounced by recipient server.'
      : eventType === 'email.complained'
        ? 'Recipient marked email as spam.'
        : eventType === 'email.delivery_delayed'
          ? 'Email delivery delayed by provider.'
          : eventType === 'email.failed'
            ? 'Email delivery failed.'
            : null;

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: result, error: rpcErr } = await supabaseAdmin.rpc(
    'apply_notification_webhook_event',
    {
      p_event_id: svixId!.trim(),
      p_provider_message_id: providerMessageId,
      p_event_type: eventType,
      p_event_at: eventAt,
      p_error: safeError,
    },
  );

  if (rpcErr) {
    console.error('[resend-webhook] apply failed:', rpcErr.code ?? 'db_error');
    return jsonResponse({ error: 'Failed to process webhook event.' }, 500);
  }

  return jsonResponse((result ?? { applied: false }) as Record<string, unknown>, 200);
});
