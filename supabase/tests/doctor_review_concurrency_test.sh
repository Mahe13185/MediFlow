#!/usr/bin/env bash
# MediFlow Phase 6 Milestone 1 — Multi-Session Concurrent Doctor Application Review Test
# Fires two independent psql Admin sessions reviewing the same pending application simultaneously.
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
ADM1="a3000000-0000-0000-0000-000000000001"
ADM2="a3000000-0000-0000-0000-000000000002"
DEPT_ID="$(q "SELECT id FROM public.departments WHERE slug = 'general-medicine' LIMIT 1;")"

TMPDIR_RUN="$(mktemp -d)"
trap 'rm -rf "$TMPDIR_RUN"' EXIT

q "
INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
VALUES
  ('${ADM1}', 'd6c.adm1.${TS}@mediflow.invalid', now(), '{\"full_name\":\"Conc Admin 1\"}'),
  ('${ADM2}', 'd6c.adm2.${TS}@mediflow.invalid', now(), '{\"full_name\":\"Conc Admin 2\"}');
UPDATE public.profiles SET role = 'admin' WHERE id IN ('${ADM1}', '${ADM2}');
" >/dev/null

APP_ID="$(q "
SELECT (public.submit_doctor_application(
  'Dr. Concurrent', 'd6c.doc.${TS}@mediflow.invalid', '+91 98000 90001',
  '${DEPT_ID}'::uuid, 'General Medicine', 'MBBS, MD', 'CONC-${TS}', 6, NULL
) ->> 'id');
" | grep -E '^[0-9a-f-]{36}$' | head -n 1)"

[[ -n "$APP_ID" ]] || { echo "FAIL: Could not create doctor application"; exit 1; }

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', '${ADM1}', 'role', 'authenticated')::text, true);
SELECT public.review_doctor_application('${APP_ID}'::uuid, 'approved', 'Concurrent approve 1');
COMMIT;
" >"$TMPDIR_RUN/a1.out" 2>"$TMPDIR_RUN/a1.err" &
PID1=$!

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', '${ADM2}', 'role', 'authenticated')::text, true);
SELECT public.review_doctor_application('${APP_ID}'::uuid, 'rejected', 'Concurrent reject 2');
COMMIT;
" >"$TMPDIR_RUN/a2.out" 2>"$TMPDIR_RUN/a2.err" &
PID2=$!

RC1=0; wait "$PID1" || RC1=$?
RC2=0; wait "$PID2" || RC2=$?

SUCCEEDED=0; FAILED=0
[[ "$RC1" -eq 0 ]] && SUCCEEDED=$((SUCCEEDED + 1)) || FAILED=$((FAILED + 1))
[[ "$RC2" -eq 0 ]] && SUCCEEDED=$((SUCCEEDED + 1)) || FAILED=$((FAILED + 1))

if [[ "$SUCCEEDED" -ne 1 || "$FAILED" -ne 1 ]]; then
  echo "FAIL: Expected 1 success & 1 failure; got success=$SUCCEEDED fail=$FAILED" >&2
  exit 1
fi

ERR_TEXT="$(cat "$TMPDIR_RUN/a1.err" "$TMPDIR_RUN/a2.err")"
echo "$ERR_TEXT" | grep -q "ALREADY_REVIEWED" || {
  echo "FAIL: Losing session did not fail with ALREADY_REVIEWED: $ERR_TEXT" >&2
  exit 1
}

AUDIT_COUNT="$(q "SELECT count(*) FROM public.audit_logs WHERE entity_id = '${APP_ID}'::uuid AND action IN ('doctor_application.approved', 'doctor_application.rejected');")"
NOTIF_COUNT="$(q "SELECT count(*) FROM public.notifications WHERE idempotency_key LIKE 'doctor_app:${APP_ID}:%';")"

[[ "$AUDIT_COUNT" -eq 1 && "$NOTIF_COUNT" -eq 1 ]] || {
  echo "FAIL: audit=$AUDIT_COUNT notif=$NOTIF_COUNT (expected 1 each)" >&2
  exit 1
}

echo "PASS: Concurrent doctor application review serialized cleanly (1 won, 1 ALREADY_REVIEWED, 1 audit, 1 notification)."
