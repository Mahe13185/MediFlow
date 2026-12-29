#!/usr/bin/env bash
# MediFlow Phase 5 Milestone 2 — Multi-Session Concurrent Identity-Change Review Test
# Fires two independent psql sessions against the same pending request simultaneously.
# Asserts strictly 1 succeeds, 1 fails with ALREADY_REVIEWED, 1 audit log, 1 notification.

set -euo pipefail

DATABASE_URL="${DATABASE_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"

case "$DATABASE_URL" in
  *localhost*|*127.0.0.1*) ;;
  *) echo "REFUSING non-local DATABASE_URL" >&2; exit 1 ;;
esac

q() {
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "$1"
}

TS="$(date +%s)"
ADMIN_UID="93000000-0000-0000-0000-000000000001"
HD_UID="93000000-0000-0000-0000-000000000002"
PAT_UID="93000000-0000-0000-0000-000000000003"

TMPDIR_RUN="$(mktemp -d)"
cleanup() {
  rm -rf "$TMPDIR_RUN"
}
trap cleanup EXIT

# Seed committed synthetic fixtures for concurrent sessions
q "
INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
VALUES
  ('${ADMIN_UID}', 'conc.adm.${TS}@mediflow.invalid', now(), '{\"full_name\":\"Conc Admin\"}'),
  ('${HD_UID}',    'conc.hd.${TS}@mediflow.invalid',  now(), '{\"full_name\":\"Conc HelpDesk\"}'),
  ('${PAT_UID}',   'conc.pat.${TS}@mediflow.invalid', now(), '{\"full_name\":\"Conc Patient\",\"date_of_birth\":\"1991-01-01\",\"phone\":\"+91 98000 55555\"}');
UPDATE public.profiles SET role = 'admin' WHERE id = '${ADMIN_UID}';
UPDATE public.profiles SET role = 'receptionist' WHERE id = '${HD_UID}';
" >/dev/null

REQ_ID="$(q "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', '${PAT_UID}', 'role', 'authenticated')::text, true);
SELECT id FROM public.submit_patient_identity_change_request('full_legal_name', 'Conc Updated Name', 'Concurrent test verification reason');
COMMIT;
" | grep -E '^[0-9a-f-]{36}$' | head -n 1)"

[[ -n "$REQ_ID" ]] || { echo "FAIL: Could not create pending request"; exit 1; }

# Run Admin approval and Help Desk rejection concurrently in separate sessions
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', '${ADMIN_UID}', 'role', 'authenticated')::text, true);
SELECT public.review_patient_identity_change_request('${REQ_ID}'::uuid, 'approved', 'Admin concurrent approve');
COMMIT;
" >"$TMPDIR_RUN/s1.out" 2>"$TMPDIR_RUN/s1.err" &
PID1=$!

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', '${HD_UID}', 'role', 'authenticated')::text, true);
SELECT public.review_patient_identity_change_request('${REQ_ID}'::uuid, 'rejected', 'Help Desk concurrent reject');
COMMIT;
" >"$TMPDIR_RUN/s2.out" 2>"$TMPDIR_RUN/s2.err" &
PID2=$!

RC1=0; wait "$PID1" || RC1=$?
RC2=0; wait "$PID2" || RC2=$?

SUCCEEDED=0
FAILED=0
[[ "$RC1" -eq 0 ]] && SUCCEEDED=$((SUCCEEDED + 1)) || FAILED=$((FAILED + 1))
[[ "$RC2" -eq 0 ]] && SUCCEEDED=$((SUCCEEDED + 1)) || FAILED=$((FAILED + 1))

if [[ "$SUCCEEDED" -ne 1 || "$FAILED" -ne 1 ]]; then
  echo "FAIL: Expected exactly 1 success and 1 failure; got success=$SUCCEEDED fail=$FAILED" >&2
  echo "s1.err: $(cat "$TMPDIR_RUN/s1.err")" >&2
  echo "s2.err: $(cat "$TMPDIR_RUN/s2.err")" >&2
  exit 1
fi

ERR_TEXT="$(cat "$TMPDIR_RUN/s1.err" "$TMPDIR_RUN/s2.err")"
echo "$ERR_TEXT" | grep -q "ALREADY_REVIEWED" || {
  echo "FAIL: Losing session did not fail with ALREADY_REVIEWED: $ERR_TEXT" >&2
  exit 1
}

AUDIT_COUNT="$(q "SELECT count(*) FROM public.audit_logs WHERE entity_id = '${REQ_ID}'::uuid AND action IN ('patient.identity_change_approved', 'patient.identity_change_rejected');")"
NOTIF_COUNT="$(q "SELECT count(*) FROM public.notifications WHERE idempotency_key LIKE 'identity_change:${REQ_ID}:%';")"

[[ "$AUDIT_COUNT" -eq 1 ]] || { echo "FAIL: Expected 1 review audit log, got $AUDIT_COUNT" >&2; exit 1; }
[[ "$NOTIF_COUNT" -eq 1 ]] || { echo "FAIL: Expected 1 queued notification, got $NOTIF_COUNT" >&2; exit 1; }

echo "PASS: Concurrent review serialized cleanly (1 won, 1 ALREADY_REVIEWED, 1 audit log, 1 notification)."
