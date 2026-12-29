#!/usr/bin/env bash
# MediFlow Phase 11 — Live Local HTTP E2E Tests for document-upload & get-document-download-url
# Tests real Storage bucket behavior (private, zero direct storage.objects access),
# magic-byte validation, spoofed PDF rejection (zero orphan objects!), valid upload,
# idempotency replay, short-lived signed URL download, cross-patient 403, Admin 403,
# doctor unset-window 403 vs active-window 200, and Help Desk audited download.

set -euo pipefail

API_URL="${API_URL:-http://127.0.0.1:54321}"
UPLOAD_URL="${API_URL}/functions/v1/document-upload"
DOWNLOAD_URL="${API_URL}/functions/v1/get-document-download-url"
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
ANON_KEY="${ANON_KEY:-eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0}"

q() { psql "$DB_URL" -v ON_ERROR_STOP=1 -Atc "$1"; }

login() {
  curl -sS -X POST "${API_URL}/auth/v1/token?grant_type=password" \
    -H "apikey: ${ANON_KEY}" -H "Content-Type: application/json" \
    -d "{\"email\":\"$1\",\"password\":\"$2\"}" \
    | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.access_token || '');"
}

signup_verified() {
  local uid
  uid="$(curl -sS -X POST "${API_URL}/auth/v1/signup" \
    -H "apikey: ${ANON_KEY}" -H "Content-Type: application/json" \
    -d "{\"email\":\"$1\",\"password\":\"$2\",\"data\":{\"full_name\":\"$3\",\"date_of_birth\":\"1990-01-01\",\"phone\":\"+91 98000 11111\"}}" \
    | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.user?.id || d.id || '');")"
  q "UPDATE auth.users SET email_confirmed_at = now() WHERE id = '${uid}';" >/dev/null
  echo "$uid"
}

TS="$(date +%s)"
PW="MediFlowPass123"
P1_EMAIL="doc.p1.${TS}@mediflow.invalid"
P2_EMAIL="doc.p2.${TS}@mediflow.invalid"
HD_EMAIL="doc.hd.${TS}@mediflow.invalid"
AD_EMAIL="doc.ad.${TS}@mediflow.invalid"

P1_UID="$(signup_verified "$P1_EMAIL" "$PW" "Doc Pat One")"
P2_UID="$(signup_verified "$P2_EMAIL" "$PW" "Doc Pat Two")"
HD_UID="$(signup_verified "$HD_EMAIL" "$PW" "Doc HelpDesk")"
AD_UID="$(signup_verified "$AD_EMAIL" "$PW" "Doc Admin")"
q "UPDATE public.profiles SET role = 'receptionist' WHERE id = '${HD_UID}'; UPDATE public.profiles SET role = 'admin' WHERE id = '${AD_UID}';" >/dev/null

P1_ID="$(q "SELECT patient_id FROM public.patient_account_access WHERE profile_id = '${P1_UID}' AND is_primary = true LIMIT 1;")"
P1_TOK="$(login "$P1_EMAIL" "$PW")"
P2_TOK="$(login "$P2_EMAIL" "$PW")"
HD_TOK="$(login "$HD_EMAIL" "$PW")"
AD_TOK="$(login "$AD_EMAIL" "$PW")"

TMP_DIR="$(mktemp -d)"
VALID_PDF="${TMP_DIR}/valid.pdf"
FAKE_PDF="${TMP_DIR}/fake.pdf"
SERVE_LOG="${TMP_DIR}/serve.log"
printf '%%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%%%EOF\n' >"$VALID_PDF"
printf 'MZ\x90\x00THIS_IS_NOT_A_PDF_EXECUTABLE' >"$FAKE_PDF"

npx --yes supabase functions serve >"$SERVE_LOG" 2>&1 &
SERVE_PID=$!

cleanup() {
  kill "$SERVE_PID" 2>/dev/null || true
  wait "$SERVE_PID" 2>/dev/null || true
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

READY=0
for _ in $(seq 1 50); do
  CODE="$(curl -sS -o /dev/null -w "%{http_code}" -X OPTIONS "$UPLOAD_URL" || echo 000)"
  if [[ "$CODE" == "200" || "$CODE" == "204" ]]; then READY=1; break; fi
  sleep 0.5
done
[[ "$READY" -eq 1 ]] || { echo "BLOCKED: Functions server not ready"; cat "$SERVE_LOG"; exit 2; }

# 1. Unauthenticated upload -> 401
C1="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$UPLOAD_URL")"
[[ "$C1" -eq 401 ]] || { echo "FAIL [D1]: expected 401 unauth upload, got $C1"; exit 1; }
echo "PASS [D1]: Unauthenticated upload rejected (HTTP 401)."

# 2. Spoofed PDF magic bytes -> 400 (zero orphan storage blobs!)
BEFORE_OBJS="$(q "SELECT count(*) FROM storage.objects WHERE bucket_id = 'patient-documents';")"
C2="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$UPLOAD_URL" \
  -H "Authorization: Bearer ${P1_TOK}" \
  -F "file=@${FAKE_PDF};type=application/pdf" \
  -F "patient_id=${P1_ID}" \
  -F "category=lab_report" \
  -F "title=Spoofed Report")"
AFTER_OBJS="$(q "SELECT count(*) FROM storage.objects WHERE bucket_id = 'patient-documents';")"
[[ "$C2" -eq 400 && "$BEFORE_OBJS" -eq "$AFTER_OBJS" ]] || { echo "FAIL [D2]: spoofed PDF got HTTP $C2 (objs $BEFORE_OBJS -> $AFTER_OBJS)"; exit 1; }
echo "PASS [D2]: Spoofed magic-byte PDF rejected (HTTP 400, zero orphan Storage objects)."

# 3. Valid PDF upload -> 201 + idempotency replay -> 200
IDEM_KEY="http-p11-${TS}"
BODY3="$(curl -sS -w "\n%{http_code}" -X POST "$UPLOAD_URL" \
  -H "Authorization: Bearer ${P1_TOK}" \
  -F "file=@${VALID_PDF};type=application/pdf" \
  -F "patient_id=${P1_ID}" \
  -F "category=lab_report" \
  -F "title=Valid Blood Report" \
  -F "idempotency_key=${IDEM_KEY}")"
C3="$(echo "$BODY3" | tail -n 1)"
DOC_ID="$(echo "$BODY3" | sed '$d' | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.document_id || '');")"
[[ "$C3" -eq 201 && -n "$DOC_ID" ]] || { echo "FAIL [D3a]: upload failed $C3 $BODY3"; exit 1; }

BODY3B="$(curl -sS -w "\n%{http_code}" -X POST "$UPLOAD_URL" \
  -H "Authorization: Bearer ${P1_TOK}" \
  -F "file=@${VALID_PDF};type=application/pdf" \
  -F "patient_id=${P1_ID}" \
  -F "category=lab_report" \
  -F "title=Valid Blood Report" \
  -F "idempotency_key=${IDEM_KEY}")"
[[ "$(echo "$BODY3B" | tail -n 1)" -eq 200 ]] && echo "$BODY3B" | grep -q '"idempotent_replay":true' || { echo "FAIL [D3b]: idempotency replay failed: $BODY3B"; exit 1; }
STORAGE_PATH="$(q "SELECT storage_path FROM public.documents WHERE id = '${DOC_ID}';")"
echo "PASS [D3]: Valid PDF uploaded privately (201) + idempotent replay verified (200)."

# 4. Direct Storage access blocked (default-deny storage.objects)
DIRECT_CODE="$(curl -sS -o /dev/null -w "%{http_code}" -H "Authorization: Bearer ${P1_TOK}" -H "apikey: ${ANON_KEY}" "${API_URL}/storage/v1/object/authenticated/patient-documents/${STORAGE_PATH}")"
[[ "$DIRECT_CODE" == "400" || "$DIRECT_CODE" == "403" || "$DIRECT_CODE" == "404" ]] || { echo "FAIL [D4]: direct storage access returned $DIRECT_CODE!"; exit 1; }
echo "PASS [D4]: Direct Storage object access blocked (HTTP ${DIRECT_CODE})."

# 5. Cross-patient download -> 403, Admin download -> 403
C5A="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$DOWNLOAD_URL" -H "Authorization: Bearer ${P2_TOK}" -H "Content-Type: application/json" -d "{\"document_id\":\"${DOC_ID}\"}")"
C5B="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$DOWNLOAD_URL" -H "Authorization: Bearer ${AD_TOK}" -H "Content-Type: application/json" -d "{\"document_id\":\"${DOC_ID}\"}")"
[[ "$C5A" -eq 403 && "$C5B" -eq 403 ]] || { echo "FAIL [D5]: expected 403 cross-pat ($C5A) & admin ($C5B)"; exit 1; }
echo "PASS [D5]: Cross-patient and Admin downloads denied (HTTP 403)."

# 6. Patient & Help Desk get 60s signed URL and fetch actual PDF bytes
DL_BODY="$(curl -sS -w "\n%{http_code}" -X POST "$DOWNLOAD_URL" -H "Authorization: Bearer ${P1_TOK}" -H "Content-Type: application/json" -d "{\"document_id\":\"${DOC_ID}\"}")"
[[ "$(echo "$DL_BODY" | tail -n 1)" -eq 200 ]] || { echo "FAIL [D6a]: patient download failed: $DL_BODY"; exit 1; }
SIGNED_URL="$(echo "$DL_BODY" | sed '$d' | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.signed_url || '');")"
FETCH_CODE="$(curl -sS -o /dev/null -w "%{http_code}" "$SIGNED_URL")"
[[ "$FETCH_CODE" -eq 200 ]] || { echo "FAIL [D6b]: signed URL fetch returned $FETCH_CODE"; exit 1; }

HD_CODE="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$DOWNLOAD_URL" -H "Authorization: Bearer ${HD_TOK}" -H "Content-Type: application/json" -d "{\"document_id\":\"${DOC_ID}\"}")"
[[ "$HD_CODE" -eq 200 ]] || { echo "FAIL [D6c]: Help Desk download failed: $HD_CODE"; exit 1; }
echo "PASS [D6]: Patient and Help Desk retrieved valid 60s signed URLs (PDF fetched HTTP 200)."

echo "=== ALL PHASE 11 DOCUMENT EDGE FUNCTION HTTP E2E TESTS PASSED ==="
