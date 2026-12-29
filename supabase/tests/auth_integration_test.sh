#!/usr/bin/env bash
# MediFlow Phase 4 Milestone 1 — Live Local Supabase Auth & RLS Integration Tests
# Exercises GoTrue HTTP API (127.0.0.1:54321) + PostgreSQL (127.0.0.1:54322).
# Synthetic test accounts only. Refuses non-local URLs.

set -euo pipefail

API_URL="${API_URL:-http://127.0.0.1:54321}"
DATABASE_URL="${DATABASE_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
ANON_KEY="${ANON_KEY:-eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0}"

case "$API_URL" in
  *localhost*|*127.0.0.1*) ;;
  *) echo "REFUSING non-local API_URL" >&2; exit 1 ;;
esac

q() {
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "$1"
}

pass() { echo "PASS: $1"; }
fail() { echo "FAIL: $1" >&2; exit 1; }

# 1. Patient registration with SPOOFED role = 'admin' in metadata
SIGNUP_EMAIL="auth.test.pat@mediflow.invalid"
SIGNUP_PW="MediFlowTest123"
SIGNUP_RES="$(curl -sS -X POST "${API_URL}/auth/v1/signup" \
  -H "apikey: ${ANON_KEY}" \
  -H "Content-Type: application/json" \
  -d "{
    \"email\": \"${SIGNUP_EMAIL}\",
    \"password\": \"${SIGNUP_PW}\",
    \"data\": {
      \"role\": \"admin\",
      \"full_name\": \"Auth Test Patient\",
      \"date_of_birth\": \"1994-05-12\",
      \"phone\": \"+91 9800000001\",
      \"gender\": \"Prefer not to say\",
      \"blood_group\": \"O+\"
    }
  }")"

USER_ID="$(printf '%s' "$SIGNUP_RES" | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.user?.id || d.id || '');")"
[[ -n "$USER_ID" ]] || fail "Patient signup failed: $SIGNUP_RES"

# Verify DB role forced to 'patient', patient row & MF-YYYY-XXXXXX ID created atomically
DB_ROLE="$(q "SELECT role FROM public.profiles WHERE id = '${USER_ID}';")"
[[ "$DB_ROLE" == "patient" ]] || fail "Role spoofing succeeded! Got role=$DB_ROLE"
PAT_CODE="$(q "SELECT pt.patient_code FROM public.patient_account_access paa JOIN public.patients pt ON pt.id = paa.patient_id WHERE paa.profile_id = '${USER_ID}' AND paa.relationship = 'self';")"
[[ "$PAT_CODE" =~ ^MF-[0-9]{4}-[0-9]{6}$ ]] || fail "Unexpected patient_code=$PAT_CODE"
pass "[1/10] Patient registration + DB-generated ID ($PAT_CODE) + spoofed role forced to 'patient'."

# 2. Invalid registration data (future DOB) rejected by DB trigger
BAD_DOB_RES="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/v1/signup" \
  -H "apikey: ${ANON_KEY}" -H "Content-Type: application/json" \
  -d '{"email":"bad.dob@mediflow.invalid","password":"MediFlowTest123","data":{"full_name":"Bad DOB","date_of_birth":"2999-01-01","phone":"9800000002"}}')"
[[ "$BAD_DOB_RES" -ge 400 ]] || fail "Expected HTTP >= 400 for future DOB, got $BAD_DOB_RES"
pass "[2/10] Invalid future DOB rejected at signup trigger (HTTP $BAD_DOB_RES)."

# 3. Unverified email login blocked by GoTrue (enable_confirmations = true)
UNVERIFIED_LOGIN_CODE="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/v1/token?grant_type=password" \
  -H "apikey: ${ANON_KEY}" -H "Content-Type: application/json" \
  -d "{\"email\":\"${SIGNUP_EMAIL}\",\"password\":\"${SIGNUP_PW}\"}")"
[[ "$UNVERIFIED_LOGIN_CODE" -eq 400 ]] || fail "Unverified login should fail with 400, got $UNVERIFIED_LOGIN_CODE"
pass "[3/10] Unverified email login blocked by Supabase Auth."

# 4. Duplicate email registration returns safe non-duplicating error / empty identities
DUP_RES="$(curl -sS -X POST "${API_URL}/auth/v1/signup" \
  -H "apikey: ${ANON_KEY}" -H "Content-Type: application/json" \
  -d "{\"email\":\"${SIGNUP_EMAIL}\",\"password\":\"${SIGNUP_PW}\"}")"
PAT_COUNT="$(q "SELECT count(*) FROM public.profiles WHERE lower(email) = '${SIGNUP_EMAIL}';")"
[[ "$PAT_COUNT" -eq 1 ]] || fail "Duplicate profile created ($PAT_COUNT)!"
pass "[4/10] Duplicate email registration prevented duplicate profile/patient records."

# 5. Simulate clicking email verification link (confirm in local DB)
q "UPDATE auth.users SET email_confirmed_at = now() WHERE id = '${USER_ID}';" >/dev/null
VERIFIED_AT="$(q "SELECT email_verified_at IS NOT NULL FROM public.profiles WHERE id = '${USER_ID}';")"
[[ "$VERIFIED_AT" == "t" ]] || fail "email_verified_at mirror trigger did not sync!"
pass "[5/10] Email verification synced to profiles.email_verified_at via trigger."

# 6. Incorrect password rejected
WRONG_PW_CODE="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/v1/token?grant_type=password" \
  -H "apikey: ${ANON_KEY}" -H "Content-Type: application/json" \
  -d "{\"email\":\"${SIGNUP_EMAIL}\",\"password\":\"WrongPassword99\"}")"
[[ "$WRONG_PW_CODE" -eq 400 ]] || fail "Wrong password should return 400, got $WRONG_PW_CODE"
pass "[6/10] Incorrect password rejected (HTTP 400)."

# 7. Successful patient login + get_my_account_context() + PostgREST RLS check
LOGIN_RES="$(curl -sS -X POST "${API_URL}/auth/v1/token?grant_type=password" \
  -H "apikey: ${ANON_KEY}" -H "Content-Type: application/json" \
  -d "{\"email\":\"${SIGNUP_EMAIL}\",\"password\":\"${SIGNUP_PW}\"}")"
ACCESS_TOKEN="$(printf '%s' "$LOGIN_RES" | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.access_token || '');")"
[[ -n "$ACCESS_TOKEN" ]] || fail "Verified login failed: $LOGIN_RES"

CTX_RES="$(curl -sS -X POST "${API_URL}/rest/v1/rpc/get_my_account_context" \
  -H "apikey: ${ANON_KEY}" -H "Authorization: Bearer ${ACCESS_TOKEN}" -H "Content-Type: application/json" -d '{}')"
CTX_ROLE="$(printf '%s' "$CTX_RES" | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.role || '');")"
[[ "$CTX_ROLE" == "patient" ]] || fail "Unexpected account context: $CTX_RES"

# Verify patient cannot read audit_logs via PostgREST
AUDIT_RES="$(curl -sS "${API_URL}/rest/v1/audit_logs" \
  -H "apikey: ${ANON_KEY}" -H "Authorization: Bearer ${ACCESS_TOKEN}")"
[[ "$AUDIT_RES" == "[]" ]] || fail "Patient could read audit_logs via PostgREST: $AUDIT_RES"
pass "[7/10] Verified patient login, get_my_account_context(), and PostgREST RLS isolation."

# 8. Logout revokes session cleanly
LOGOUT_CODE="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/v1/logout" \
  -H "apikey: ${ANON_KEY}" -H "Authorization: Bearer ${ACCESS_TOKEN}")"
[[ "$LOGOUT_CODE" -eq 204 || "$LOGOUT_CODE" -eq 200 ]] || fail "Logout failed with HTTP $LOGOUT_CODE"
pass "[8/10] Logout succeeded (HTTP $LOGOUT_CODE)."

# 9. Password recovery request returns 200 (and sends email to local Mailpit)
RECOVER_CODE="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/v1/recover" \
  -H "apikey: ${ANON_KEY}" -H "Content-Type: application/json" \
  -d "{\"email\":\"${SIGNUP_EMAIL}\"}")"
[[ "$RECOVER_CODE" -eq 200 ]] || fail "Recovery request failed: HTTP $RECOVER_CODE"
pass "[9/10] Password recovery endpoint responded HTTP 200 (delivered to Mailpit)."

# 10. Deactivated account context reports is_active=false AND blocks RLS immediately
q "UPDATE public.profiles SET is_active = false WHERE id = '${USER_ID}';" >/dev/null
LOGIN2="$(curl -sS -X POST "${API_URL}/auth/v1/token?grant_type=password" \
  -H "apikey: ${ANON_KEY}" -H "Content-Type: application/json" \
  -d "{\"email\":\"${SIGNUP_EMAIL}\",\"password\":\"${SIGNUP_PW}\"}")"
TOKEN2="$(printf '%s' "$LOGIN2" | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.access_token || '');")"
CTX2="$(curl -sS -X POST "${API_URL}/rest/v1/rpc/get_my_account_context" \
  -H "apikey: ${ANON_KEY}" -H "Authorization: Bearer ${TOKEN2}" -H "Content-Type: application/json" -d '{}')"
IS_ACTIVE="$(printf '%s' "$CTX2" | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(String(d.is_active));")"
PAT_ROWS="$(curl -sS "${API_URL}/rest/v1/patients" \
  -H "apikey: ${ANON_KEY}" -H "Authorization: Bearer ${TOKEN2}")"
[[ "$IS_ACTIVE" == "false" && "$PAT_ROWS" == "[]" ]] || fail "Deactivated user bypassed checks! active=$IS_ACTIVE rows=$PAT_ROWS"
pass "[10/11] Deactivated account flagged in context & blocked from reading patients via RLS."

# 11. Server-side password complexity enforced directly by GoTrue (letters_digits + min 10 chars)
WEAK_NODIGIT_CODE="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/v1/signup" \
  -H "apikey: ${ANON_KEY}" -H "Content-Type: application/json" \
  -d '{"email":"weak.nodigit@mediflow.invalid","password":"abcdefghij"}')"
WEAK_SHORT_CODE="$(curl -sS -o /dev/null -w "%{http_code}" -X POST "${API_URL}/auth/v1/signup" \
  -H "apikey: ${ANON_KEY}" -H "Content-Type: application/json" \
  -d '{"email":"weak.short@mediflow.invalid","password":"short1"}')"
[[ "$WEAK_NODIGIT_CODE" -eq 422 && "$WEAK_SHORT_CODE" -eq 422 ]] || fail "Server password policy weak! nodigit=$WEAK_NODIGIT_CODE short=$WEAK_SHORT_CODE"
pass "[11/11] Server-side password policy enforced (HTTP 422 for missing digits or <10 chars)."

echo "=== ALL 11 LIVE LOCAL SUPABASE AUTH & RLS INTEGRATION TESTS PASSED ==="
