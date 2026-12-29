#!/usr/bin/env bash
# MediFlow Phase 6 Milestone 2 — Concurrent Leave Creation vs. Appointment Booking Test
# Both RPCs lock public.doctors FOR UPDATE first.
# Invariant: NEVER leave an unflagged confirmed appointment inside an active leave window.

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
DOC_UID="b3000000-0000-0000-0000-000000000001"
PAT_UID="b3000000-0000-0000-0000-000000000002"
DOC_ID="b4000000-0000-0000-0000-000000000001"
DEPT_ID="$(q "SELECT id FROM public.departments WHERE slug = 'general-medicine' LIMIT 1;")"

TMPDIR_RUN="$(mktemp -d)"
trap 'rm -rf "$TMPDIR_RUN"' EXIT

q "
INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
VALUES
  ('${DOC_UID}', 'lvc.doc.${TS}@mediflow.invalid', now(), '{\"full_name\":\"Conc Leave Doc\"}'),
  ('${PAT_UID}', 'lvc.pat.${TS}@mediflow.invalid', now(), '{\"full_name\":\"Conc Leave Pat\",\"date_of_birth\":\"1992-02-02\",\"phone\":\"+91 98000 77777\"}');
UPDATE public.profiles SET role = 'doctor' WHERE id = '${DOC_UID}';
INSERT INTO public.doctors (id, profile_id, department_id, specialty, qualifications, license_number, offered_durations_minutes, buffer_minutes)
VALUES ('${DOC_ID}', '${DOC_UID}', '${DEPT_ID}', 'General Medicine', 'MBBS', 'LVC-${TS}', ARRAY[30], 10);
" >/dev/null

PAT_ID="$(q "SELECT patient_id FROM public.patient_account_access WHERE profile_id = '${PAT_UID}' AND relationship = 'self';")"
SLOT_DATE="$(q "SELECT CASE WHEN EXTRACT(DOW FROM ((now() AT TIME ZONE 'Asia/Kolkata')::date + 2)) = 0 THEN ((now() AT TIME ZONE 'Asia/Kolkata')::date + 3) ELSE ((now() AT TIME ZONE 'Asia/Kolkata')::date + 2) END;")"
DOW="$(q "SELECT EXTRACT(DOW FROM '${SLOT_DATE}'::date)::smallint;")"
SLOT="$(q "SELECT ('${SLOT_DATE} 10:00:00'::timestamp AT TIME ZONE 'Asia/Kolkata');")"
END_SLOT="$(q "SELECT ('${SLOT_DATE} 12:00:00'::timestamp AT TIME ZONE 'Asia/Kolkata');")"

q "INSERT INTO public.doctor_schedules (doctor_id, day_of_week, start_time, end_time) VALUES ('${DOC_ID}', ${DOW}, '09:00', '18:00');" >/dev/null

# Launch Leave Creation and Booking simultaneously
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', '${DOC_UID}', 'role', 'authenticated')::text, true);
SELECT public.create_doctor_leave('${SLOT}'::timestamptz, '${END_SLOT}'::timestamptz, 'leave', 'Concurrent leave');
COMMIT;
" >"$TMPDIR_RUN/l1.out" 2>"$TMPDIR_RUN/l1.err" &
PID1=$!

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', '${PAT_UID}', 'role', 'authenticated')::text, true);
SELECT public.book_appointment('${DOC_ID}'::uuid, '${SLOT}'::timestamptz, 30, '${PAT_ID}'::uuid, 'Concurrent booking');
COMMIT;
" >"$TMPDIR_RUN/b1.out" 2>"$TMPDIR_RUN/b1.err" &
PID2=$!

RC_LEAVE=0; wait "$PID1" || RC_LEAVE=$?
RC_BOOK=0; wait "$PID2" || RC_BOOK=$?

if [[ "$RC_LEAVE" -ne 0 ]]; then
  echo "FAIL: Leave creation failed unexpectedly: $(cat "$TMPDIR_RUN/l1.err")" >&2
  exit 1
fi

if [[ "$RC_BOOK" -eq 0 ]]; then
  # Booking won first -> leave MUST have preserved, flagged it, and created an open resolution_task
  FLAGGED="$(q "SELECT requires_reassignment FROM public.appointments WHERE doctor_id = '${DOC_ID}' LIMIT 1;")"
  TASKS="$(q "SELECT count(*) FROM public.resolution_tasks rt JOIN public.appointments a ON a.id = rt.appointment_id WHERE a.doctor_id = '${DOC_ID}' AND rt.status = 'open';")"
  if [[ "$FLAGGED" != "t" || "$TASKS" -ne 1 ]]; then
    echo "FAIL: Booking won first but leave did not flag ($FLAGGED) / open resolution task ($TASKS)!" >&2
    exit 1
  fi
  echo "PASS: Booking committed first; concurrent leave preserved & flagged it with open resolution_task."
else
  # Leave won first -> booking MUST have been blocked cleanly
  grep -q "SLOT_UNAVAILABLE" "$TMPDIR_RUN/b1.err" || {
    echo "FAIL: Booking failed without SLOT_UNAVAILABLE: $(cat "$TMPDIR_RUN/b1.err")" >&2
    exit 1
  }
  APPTS="$(q "SELECT count(*) FROM public.appointments WHERE doctor_id = '${DOC_ID}';")"
  [[ "$APPTS" -eq 0 ]] || { echo "FAIL: Unexpected appointment row found!" >&2; exit 1; }
  echo "PASS: Leave committed first; concurrent booking was blocked with SLOT_UNAVAILABLE."
fi
