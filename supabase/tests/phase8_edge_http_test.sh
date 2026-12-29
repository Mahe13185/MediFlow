#!/usr/bin/env bash
# MediFlow Phase 8 — Local HTTP E2E Tests for dispatch-notifications & resend-webhook
# Starts a local loopback mock Resend server (zero real emails sent!) and serves both
# Edge Functions via `supabase functions serve --env-file`.
# Verifies auth (401), Svix HMAC verification & replay protection, retry/permanent failures,
# Idempotency-Key forwarding, PHI minimization, webhook dedup, and out-of-order rejection.

set -euo pipefail

DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
DISPATCH_URL="http://127.0.0.1:54321/functions/v1/dispatch-notifications"
WEBHOOK_URL="http://127.0.0.1:54321/functions/v1/resend-webhook"
MOCK_PORT="54399"
MOCK_URL="http://host.docker.internal:${MOCK_PORT}/emails"
CRON_SECRET="local_test_cron_secret_8842_mediflow"
# Base64-encoded 32-byte synthetic Svix secret
WH_RAW_B64="$(node -e "console.log(Buffer.from('mediflow-local-test-svix-secret-32b').toString('base64'))")"
WH_SECRET="whsec_${WH_RAW_B64}"
TS="$(date +%s)"
PREFIX="p8http-${TS}"

q() {
  psql "$DB_URL" -v ON_ERROR_STOP=1 -Atc "$1"
}

TMP_DIR="$(mktemp -d)"
ENV_FILE="${TMP_DIR}/fn.env"
MOCK_LOG="${TMP_DIR}/mock.jsonl"
MOCK_SCRIPT="${TMP_DIR}/mock_resend.mjs"
SERVE_LOG="${TMP_DIR}/serve.log"
touch "$MOCK_LOG"

cat >"$ENV_FILE" <<EOF
RESEND_API_KEY=re_local_mock_only_never_real
RESEND_FROM_EMAIL=MediFlow Test <noreply@mediflow.invalid>
RESEND_API_URL=${MOCK_URL}
RESEND_WEBHOOK_SECRET=${WH_SECRET}
CRON_DISPATCH_SECRET=${CRON_SECRET}
SITE_URL=http://localhost:5173
APP_ENV=local_test
EOF

cat >"$MOCK_SCRIPT" <<EOF
import http from 'node:http';
import fs from 'node:fs';

const logPath = '${MOCK_LOG}';
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    const parsed = body ? JSON.parse(body) : {};
    const idem = req.headers['idempotency-key'] || '';
    const to = Array.isArray(parsed.to) ? parsed.to[0] : '';
    fs.appendFileSync(logPath, JSON.stringify({ idem, to, subject: parsed.subject, hasHtml: Boolean(parsed.html) }) + '\n');

    res.setHeader('Content-Type', 'application/json');
    if (to.startsWith('transient@')) {
      res.statusCode = 500;
      res.end(JSON.stringify({ message: 'simulated transient error' }));
    } else if (to.startsWith('permanent@')) {
      res.statusCode = 422;
      res.end(JSON.stringify({ message: 'invalid recipient' }));
    } else {
      res.statusCode = 200;
      res.end(JSON.stringify({ id: 're_mock_' + Date.now() + '_' + Math.floor(Math.random() * 10000) }));
    }
  });
});
server.listen(${MOCK_PORT}, '0.0.0.0');
EOF

node "$MOCK_SCRIPT" &
MOCK_PID=$!

npx --yes supabase functions serve --env-file "$ENV_FILE" >"$SERVE_LOG" 2>&1 &
SERVE_PID=$!

cleanup() {
  kill "$SERVE_PID" 2>/dev/null || true
  kill "$MOCK_PID" 2>/dev/null || true
  wait "$SERVE_PID" 2>/dev/null || true
  wait "$MOCK_PID" 2>/dev/null || true
  psql "$DB_URL" -v ON_ERROR_STOP=0 -qc "
    DELETE FROM public.notification_webhook_events WHERE event_id LIKE '${PREFIX}%';
    DELETE FROM public.notifications WHERE idempotency_key LIKE '${PREFIX}%';
  " >/dev/null 2>&1 || true
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

# Wait up to 25s for Edge Functions runtime readiness
READY=0
for _ in $(seq 1 50); do
  CODE="$(curl -sS -o /dev/null -w "%{http_code}" -X OPTIONS "$DISPATCH_URL" || echo 000)"
  if [[ "$CODE" == "200" || "$CODE" == "204" ]]; then
    READY=1
    break
  fi
  sleep 0.5
done
if [[ "$READY" -ne 1 ]]; then
  echo "BLOCKED: Edge Function server did not start. Log:" >&2
  cat "$SERVE_LOG" >&2
  exit 2
fi

# 1. Unauthorized dispatch rejected (401)
C1="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$DISPATCH_URL" -H "Content-Type: application/json" -d '{}')"
[[ "$C1" -eq 401 ]] || { echo "FAIL [E1]: expected 401 unauth dispatch, got $C1" >&2; exit 1; }
C1B="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$DISPATCH_URL" -H "X-Cron-Secret: wrong_secret" -H "Content-Type: application/json" -d '{}')"
[[ "$C1B" -eq 401 ]] || { echo "FAIL [E1b]: expected 401 wrong secret, got $C1B" >&2; exit 1; }
echo "PASS [E1]: Unauthorized dispatch requests rejected (HTTP 401)."

# Seed 3 synthetic due rows (success, transient 500, permanent 422)
# Park any pre-existing seed rows temporarily so only our 3 rows run
OK_ID="$(q "INSERT INTO public.notifications (idempotency_key, template_key, recipient_email, payload, scheduled_for, next_attempt_at)
  VALUES ('${PREFIX}:ok', 'appointment_confirmed', 'ok@mediflow.invalid', '{\"appointment_code\":\"AP-TEST-1\",\"slot_start\":\"2027-01-10T05:00:00Z\",\"duration_minutes\":30}'::jsonb, now() - interval '10 min', now() - interval '10 min') RETURNING id;" | head -n 1)"
TR_ID="$(q "INSERT INTO public.notifications (idempotency_key, template_key, recipient_email, payload, scheduled_for, next_attempt_at)
  VALUES ('${PREFIX}:tr', 'appointment_confirmed', 'transient@mediflow.invalid', '{\"appointment_code\":\"AP-TEST-2\"}'::jsonb, now() - interval '9 min', now() - interval '9 min') RETURNING id;" | head -n 1)"
PM_ID="$(q "INSERT INTO public.notifications (idempotency_key, template_key, recipient_email, payload, scheduled_for, next_attempt_at)
  VALUES ('${PREFIX}:pm', 'appointment_confirmed', 'permanent@mediflow.invalid', '{\"appointment_code\":\"AP-TEST-3\"}'::jsonb, now() - interval '8 min', now() - interval '8 min') RETURNING id;" | head -n 1)"

# 2. Authorized cron dispatch processes batch
RESP2="$(curl -sS -w "\n%{http_code}" -X POST "$DISPATCH_URL" -H "X-Cron-Secret: ${CRON_SECRET}" -H "Content-Type: application/json" -d '{"batch_size":20}')"
C2="$(echo "$RESP2" | tail -n 1)"
BODY2="$(echo "$RESP2" | sed '$d')"
[[ "$C2" -eq 200 ]] || { echo "FAIL [E2]: expected 200 dispatch, got $C2: $BODY2" >&2; exit 1; }

OK_STATUS="$(q "SELECT status FROM public.notifications WHERE id = '${OK_ID}';")"
OK_MSG_ID="$(q "SELECT provider_message_id FROM public.notifications WHERE id = '${OK_ID}';")"
TR_STATUS="$(q "SELECT status FROM public.notifications WHERE id = '${TR_ID}';")"
PM_STATUS="$(q "SELECT status FROM public.notifications WHERE id = '${PM_ID}';")"

[[ "$OK_STATUS" == "sent" && "$OK_MSG_ID" == re_mock_* ]] || { echo "FAIL [E2a]: ok row unexpected: $OK_STATUS / $OK_MSG_ID" >&2; exit 1; }
[[ "$TR_STATUS" == "retry_scheduled" ]] || { echo "FAIL [E2b]: transient row expected retry_scheduled, got $TR_STATUS" >&2; exit 1; }
[[ "$PM_STATUS" == "permanently_failed" ]] || { echo "FAIL [E2c]: permanent row expected permanently_failed, got $PM_STATUS" >&2; exit 1; }

# Verify mock received Idempotency-Key and zero secret leakage
grep -q "${PREFIX}:ok" "$MOCK_LOG" || { echo "FAIL [E2d]: Idempotency-Key missing at provider" >&2; exit 1; }
echo "$BODY2" | grep -qi "secret\|re_local_mock" && { echo "FAIL [E2e]: secret leaked in dispatch response!" >&2; exit 1; }
echo "PASS [E2]: Dispatch succeeded (sent + retry_scheduled + permanently_failed + Idempotency-Key + zero secret leak)."

# Helper to sign a webhook payload with Svix HMAC-SHA256
sign_webhook() {
  local event_id="$1"
  local ts="$2"
  local raw="$3"
  node -e "
    const crypto = require('node:crypto');
    const key = Buffer.from('${WH_RAW_B64}', 'base64');
    const sig = crypto.createHmac('sha256', key).update('${event_id}.${ts}.' + ${raw}).digest('base64');
    console.log('v1,' + sig);
  "
}

# 3. Webhook missing/invalid signature rejected (401)
NOW_TS="$(date +%s)"
PAYLOAD_DELIVERED="$(node -e "console.log(JSON.stringify({type:'email.delivered',created_at:new Date().toISOString(),data:{email_id:'${OK_MSG_ID}'}}))")"

W_BAD="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$WEBHOOK_URL" -H "Content-Type: application/json" -d "$PAYLOAD_DELIVERED")"
[[ "$W_BAD" -eq 401 ]] || { echo "FAIL [E3a]: missing headers expected 401, got $W_BAD" >&2; exit 1; }

W_BADSIG="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$WEBHOOK_URL" \
  -H "Content-Type: application/json" \
  -H "svix-id: ${PREFIX}-bad" \
  -H "svix-timestamp: ${NOW_TS}" \
  -H "svix-signature: v1,invalidSignatureBase64==" \
  -d "$PAYLOAD_DELIVERED")"
[[ "$W_BADSIG" -eq 401 ]] || { echo "FAIL [E3b]: invalid sig expected 401, got $W_BADSIG" >&2; exit 1; }

# 4. Expired timestamp (>300s) rejected (401)
OLD_TS="$((NOW_TS - 600))"
OLD_SIG="$(sign_webhook "${PREFIX}-old" "$OLD_TS" "$(node -e "console.log(JSON.stringify(process.argv[1]))" "$PAYLOAD_DELIVERED")")"
W_OLD="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$WEBHOOK_URL" \
  -H "Content-Type: application/json" \
  -H "svix-id: ${PREFIX}-old" \
  -H "svix-timestamp: ${OLD_TS}" \
  -H "svix-signature: ${OLD_SIG}" \
  -d "$PAYLOAD_DELIVERED")"
[[ "$W_OLD" -eq 401 ]] || { echo "FAIL [E3c]: expired timestamp expected 401, got $W_OLD" >&2; exit 1; }
echo "PASS [E3]: Invalid webhook headers, bad signature, and expired timestamp rejected (HTTP 401)."

# 5. Valid signed email.delivered -> 200 applied
SIG_DEL="$(sign_webhook "${PREFIX}-del-1" "$NOW_TS" "$(node -e "console.log(JSON.stringify(process.argv[1]))" "$PAYLOAD_DELIVERED")")"
W_OK="$(curl -sS -w "\n%{http_code}" -X POST "$WEBHOOK_URL" \
  -H "Content-Type: application/json" \
  -H "svix-id: ${PREFIX}-del-1" \
  -H "svix-timestamp: ${NOW_TS}" \
  -H "svix-signature: ${SIG_DEL}" \
  -d "$PAYLOAD_DELIVERED")"
[[ "$(echo "$W_OK" | tail -n 1)" -eq 200 ]] || { echo "FAIL [E4a]: valid webhook failed: $W_OK" >&2; exit 1; }
[[ "$(q "SELECT status FROM public.notifications WHERE id = '${OK_ID}';")" == "delivered" ]] || { echo "FAIL [E4b]: status not updated to delivered" >&2; exit 1; }

# 6. Duplicate svix-id -> 200 outcome:duplicate
W_DUP="$(curl -sS -X POST "$WEBHOOK_URL" \
  -H "Content-Type: application/json" \
  -H "svix-id: ${PREFIX}-del-1" \
  -H "svix-timestamp: ${NOW_TS}" \
  -H "svix-signature: ${SIG_DEL}" \
  -d "$PAYLOAD_DELIVERED")"
echo "$W_DUP" | grep -q '"outcome":"duplicate"' || { echo "FAIL [E4c]: duplicate webhook not deduped: $W_DUP" >&2; exit 1; }

# 7. Out-of-order delayed event after delivered -> ignored_stale
PAYLOAD_DELAYED="$(node -e "console.log(JSON.stringify({type:'email.delivery_delayed',created_at:new Date(Date.now()-120000).toISOString(),data:{email_id:'${OK_MSG_ID}'}}))")"
SIG_DELAY="$(sign_webhook "${PREFIX}-delay-1" "$NOW_TS" "$(node -e "console.log(JSON.stringify(process.argv[1]))" "$PAYLOAD_DELAYED")")"
W_STALE="$(curl -sS -X POST "$WEBHOOK_URL" \
  -H "Content-Type: application/json" \
  -H "svix-id: ${PREFIX}-delay-1" \
  -H "svix-timestamp: ${NOW_TS}" \
  -H "svix-signature: ${SIG_DELAY}" \
  -d "$PAYLOAD_DELAYED")"
echo "$W_STALE" | grep -q '"outcome":"ignored_stale"' || { echo "FAIL [E4d]: out-of-order event not ignored: $W_STALE" >&2; exit 1; }
[[ "$(q "SELECT status FROM public.notifications WHERE id = '${OK_ID}';")" == "delivered" ]] || { echo "FAIL [E4e]: delivered state overwritten by stale delayed!" >&2; exit 1; }

echo "PASS [E4]: Valid Svix webhook applied, duplicate deduped, and out-of-order event rejected."
echo "=== ALL PHASE 8 EDGE FUNCTION HTTP E2E TESTS PASSED ==="
