#!/usr/bin/env bash
# MediFlow — Phase 6 Outstanding Check: Local HTTP E2E Test for provision-doctor Edge Function
# Starts `supabase functions serve provision-doctor` against local Supabase only,
# verifies 401, 403, 400, 200 (provisioning), idempotent replay, unapproved failure, and secret hygiene.

set -euo pipefail

API_URL="${API_URL:-http://127.0.0.1:54321}"
FN_URL="${FN_URL:-http://127.0.0.1:54321/functions/v1/provision-doctor}"
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
ANON_KEY="${ANON_KEY:-eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0}"

case "$FN_URL" in
  *localhost*|*127.0.0.1*) ;;
  *) echo "REFUSING non-local FN_URL" >&2; exit 1 ;;
esac

q() {
  psql "$DB_URL" -v ON_ERROR_STOP=1 -Atc "$1"
}

login() {
  local email="$1"
  local pw="$2"
  curl -sS -X POST "${API_URL}/auth/v1/token?grant_type=password" \
    -H "apikey: ${ANON_KEY}" -H "Content-Type: application/json" \
    -d "{\"email\":\"${email}\",\"password\":\"${pw}\"}" \
    | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.access_token || '');"
}

signup_verified() {
  local email="$1"
  local pw="$2"
  local name="$3"
  local uid
  uid="$(curl -sS -X POST "${API_URL}/auth/v1/signup" \
    -H "apikey: ${ANON_KEY}" -H "Content-Type: application/json" \
    -d "{\"email\":\"${email}\",\"password\":\"${pw}\",\"data\":{\"full_name\":\"${name}\",\"date_of_birth\":\"1990-01-01\",\"phone\":\"+91 98000 11111\"}}" \
    | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.user?.id || d.id || '');")"
  q "UPDATE auth.users SET email_confirmed_at = now() WHERE id = '${uid}';" >/dev/null
  echo "$uid"
}

TS="$(date +%s)"
PW="MediFlowPass123"
ADM_EMAIL="fn.adm.${TS}@mediflow.invalid"
PAT_EMAIL="fn.pat.${TS}@mediflow.invalid"
DOC_EMAIL="fn.doc.${TS}@mediflow.invalid"
UNAPP_EMAIL="fn.unapp.${TS}@mediflow.invalid"

ADM_UID="$(signup_verified "$ADM_EMAIL" "$PW" "Fn Admin")"
q "UPDATE public.profiles SET role = 'admin' WHERE id = '${ADM_UID}';" >/dev/null
signup_verified "$PAT_EMAIL" "$PW" "Fn Patient" >/dev/null

ADM_TOKEN="$(login "$ADM_EMAIL" "$PW")"
PAT_TOKEN="$(login "$PAT_EMAIL" "$PW")"
DEPT_ID="$(q "SELECT id FROM public.departments WHERE slug = 'cardiology' LIMIT 1;")"

APP_ID="$(q "SELECT (public.submit_doctor_application('Dr. HTTP Provision','${DOC_EMAIL}','+91 98000 22222','${DEPT_ID}'::uuid,'Cardiology','MBBS, MD','FN-LIC-${TS}',10,NULL) ->> 'id');" | head -n 1)"
UNAPP_ID="$(q "SELECT (public.submit_doctor_application('Dr. Unapproved','${UNAPP_EMAIL}','+91 98000 33333','${DEPT_ID}'::uuid,'Cardiology','MBBS','FN-UNAPP-${TS}',4,NULL) ->> 'id');" | head -n 1)"

q "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', '${ADM_UID}', 'role', 'authenticated')::text, true);
SELECT public.review_doctor_application('${APP_ID}'::uuid, 'approved', 'Approved for HTTP test');
COMMIT;
" >/dev/null

# Start local Edge Function server
LOG_FILE="$(mktemp)"
npx --yes supabase functions serve provision-doctor >"$LOG_FILE" 2>&1 &
SERVE_PID=$!
cleanup() {
  kill "$SERVE_PID" 2>/dev/null || true
  wait "$SERVE_PID" 2>/dev/null || true
  rm -f "$LOG_FILE"
}
trap cleanup EXIT

# Wait up to 20s for endpoint readiness
READY=0
for _ in $(seq 1 40); do
  CODE="$(curl -sS -o /dev/null -w "%{http_code}" -X OPTIONS "$FN_URL" || echo 000)"
  if [[ "$CODE" == "200" || "$CODE" == "204" ]]; then
    READY=1
    break
  fi
  sleep 0.5
done

if [[ "$READY" -ne 1 ]]; then
  echo "SKIP/BLOCKED: Local Edge Function server did not become ready. Log:" >&2
  cat "$LOG_FILE" >&2
  exit 2
fi

# 1. Unauthenticated -> 401
C1="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$FN_URL" -H "Content-Type: application/json" -d "{\"application_id\":\"${APP_ID}\"}")"
[[ "$C1" -eq 401 ]] || { echo "FAIL [HTTP-1]: Expected 401 unauthenticated, got $C1" >&2; exit 1; }
echo "PASS [HTTP-1]: Unauthenticated request rejected (HTTP $C1)."

# 2. Patient JWT -> 403
C2="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$FN_URL" -H "Authorization: Bearer ${PAT_TOKEN}" -H "Content-Type: application/json" -d "{\"application_id\":\"${APP_ID}\"}")"
[[ "$C2" -eq 403 ]] || { echo "FAIL [HTTP-2]: Expected 403 for patient role, got $C2" >&2; exit 1; }
echo "PASS [HTTP-2]: Unauthorized patient JWT rejected (HTTP $C2)."

# 3. Invalid UUID -> 400
C3="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$FN_URL" -H "Authorization: Bearer ${ADM_TOKEN}" -H "Content-Type: application/json" -d '{"application_id":"not-a-uuid"}')"
[[ "$C3" -eq 400 ]] || { echo "FAIL [HTTP-3]: Expected 400 invalid UUID, got $C3" >&2; exit 1; }
echo "PASS [HTTP-3]: Invalid application_id rejected (HTTP $C3)."

# 4. Unapproved application -> 400
C4="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$FN_URL" -H "Authorization: Bearer ${ADM_TOKEN}" -H "Content-Type: application/json" -d "{\"application_id\":\"${UNAPP_ID}\"}")"
[[ "$C4" -eq 400 ]] || { echo "FAIL [HTTP-4]: Expected 400 unapproved app, got $C4" >&2; exit 1; }
echo "PASS [HTTP-4]: Unapproved application rejected (HTTP $C4)."

# 5. Authorized Admin provisions approved doctor -> 200
BODY5="$(curl -sS -w "\n%{http_code}" -X POST "$FN_URL" -H "Authorization: Bearer ${ADM_TOKEN}" -H "Content-Type: application/json" -d "{\"application_id\":\"${APP_ID}\"}")"
C5="$(echo "$BODY5" | tail -n 1)"
JSON5="$(echo "$BODY5" | sed '$d')"
[[ "$C5" -eq 200 ]] || { echo "FAIL [HTTP-5]: Expected 200 provision, got $C5: $JSON5" >&2; exit 1; }
echo "$JSON5" | grep -q '"provisioning_status":"provisioned"' || { echo "FAIL [HTTP-5]: Unexpected body: $JSON5" >&2; exit 1; }
echo "$JSON5" | grep -qi "service_role" && { echo "FAIL [HTTP-5]: Leaked service_role in body!" >&2; exit 1; }
echo "PASS [HTTP-5]: Authorized Admin provisioned doctor over HTTP (HTTP 200, no secret leakage)."

# 6. Duplicate/retry call -> 200 idempotent_replay:true & single doctor row
BODY6="$(curl -sS -w "\n%{http_code}" -X POST "$FN_URL" -H "Authorization: Bearer ${ADM_TOKEN}" -H "Content-Type: application/json" -d "{\"application_id\":\"${APP_ID}\"}")"
C6="$(echo "$BODY6" | tail -n 1)"
JSON6="$(echo "$BODY6" | sed '$d')"
[[ "$C6" -eq 200 ]] && echo "$JSON6" | grep -q '"idempotent_replay":true' || { echo "FAIL [HTTP-6]: Retry not idempotent: $C6 $JSON6" >&2; exit 1; }
DOC_COUNT="$(q "SELECT count(*) FROM public.doctors WHERE upper(license_number) = 'FN-LIC-${TS}';")"
[[ "$DOC_COUNT" -eq 1 ]] || { echo "FAIL [HTTP-6]: Expected 1 doctor row, got $DOC_COUNT" >&2; exit 1; }
echo "PASS [HTTP-6]: Idempotent HTTP retry confirmed (single doctor row, idempotent_replay:true)."

echo "=== ALL 6 PROVISION-DOCTOR EDGE FUNCTION HTTP E2E TESTS PASSED ==="
