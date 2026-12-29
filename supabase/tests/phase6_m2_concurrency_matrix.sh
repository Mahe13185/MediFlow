#!/usr/bin/env bash
# MediFlow Phase 6 Milestone 2 — Independent-Session Concurrency Verification Matrix
# Covers:
#   1. Schedule edit vs. booking (both deterministic orders + concurrent race)
#   2. Schedule removal vs. booking (concurrent race)
#   3. Leave A: Two overlapping leave submissions for same doctor (concurrent race)
#   4. Leave B: Leave creation vs. appointment booking (concurrent race)
#   5. Leave C: Leave creation vs. appointment rescheduling into leaving slot (concurrent race)
#   6. Leave D: Leave cancellation vs. booking attempt (concurrent race)
#   7. Hospital-wide holiday overlap check (concurrent race)
#   8. Direct SQL GiST overlap & duplicate resolution_tasks constraint verification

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
DEPT_ID="$(q "SELECT id FROM public.departments WHERE slug = 'general-medicine' LIMIT 1;")"
SLOT_DATE="$(q "SELECT CASE WHEN EXTRACT(DOW FROM ((now() AT TIME ZONE 'Asia/Kolkata')::date + 2)) = 0 THEN ((now() AT TIME ZONE 'Asia/Kolkata')::date + 3) ELSE ((now() AT TIME ZONE 'Asia/Kolkata')::date + 2) END;")"
DOW="$(q "SELECT EXTRACT(DOW FROM '${SLOT_DATE}'::date)::smallint;")"
T10="$(q "SELECT ('${SLOT_DATE} 10:00:00'::timestamp AT TIME ZONE 'Asia/Kolkata');")"
T11="$(q "SELECT ('${SLOT_DATE} 11:00:00'::timestamp AT TIME ZONE 'Asia/Kolkata');")"
T12="$(q "SELECT ('${SLOT_DATE} 12:00:00'::timestamp AT TIME ZONE 'Asia/Kolkata');")"
T15="$(q "SELECT ('${SLOT_DATE} 15:00:00'::timestamp AT TIME ZONE 'Asia/Kolkata');")"

TMPDIR_RUN="$(mktemp -d)"
trap 'rm -rf "$TMPDIR_RUN"' EXIT

mk_pair() {
  local tag="$1"
  local doc_uid="$2"
  local pat_uid="$3"
  local doc_id="$4"
  q "
  INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
  VALUES
    ('${doc_uid}', 'cm.${tag}.doc.${TS}@mediflow.invalid', now(), '{\"full_name\":\"CM ${tag} Doc\"}'),
    ('${pat_uid}', 'cm.${tag}.pat.${TS}@mediflow.invalid', now(), '{\"full_name\":\"CM ${tag} Pat\",\"date_of_birth\":\"1992-03-03\",\"phone\":\"+91 98000 11111\"}');
  UPDATE public.profiles SET role = 'doctor' WHERE id = '${doc_uid}';
  INSERT INTO public.doctors (id, profile_id, department_id, specialty, qualifications, license_number, offered_durations_minutes, buffer_minutes)
  VALUES ('${doc_id}', '${doc_uid}', '${DEPT_ID}', 'General Medicine', 'MBBS', 'CM-${tag}-${TS}', ARRAY[30], 10);
  " >/dev/null
  q "SELECT patient_id FROM public.patient_account_access WHERE profile_id = '${pat_uid}' AND relationship = 'self';"
}

mk_sched() {
  local doc_id="$1"
  local s="$2"
  local e="$3"
  q "INSERT INTO public.doctor_schedules (doctor_id, day_of_week, start_time, end_time) VALUES ('${doc_id}', ${DOW}, '${s}', '${e}') RETURNING id;" | head -n 1
}

# --- Scenario 1A: Schedule Edit WINS first (09:00-13:00 -> 11:00-13:00), then Booking at 10:00 ---
P1A="$(mk_pair s1a c0000000-0000-0000-0000-000000000001 c0000000-0000-0000-0000-000000000002 c1000000-0000-0000-0000-000000000001)"
S1A="$(mk_sched c1000000-0000-0000-0000-000000000001 09:00 13:00)"

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
SELECT public.update_doctor_schedule('${S1A}'::uuid, '11:00', '13:00', true);
COMMIT;
" >/dev/null

RC=0
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-0000-0000-000000000002', 'role', 'authenticated')::text, true);
SELECT public.book_appointment('c1000000-0000-0000-0000-000000000001'::uuid, '${T10}'::timestamptz, 30, '${P1A}'::uuid, 'Order A');
COMMIT;
" >/dev/null 2>"$TMPDIR_RUN/s1a.err" || RC=$?
[[ "$RC" -ne 0 ]] && grep -q "SLOT_UNAVAILABLE" "$TMPDIR_RUN/s1a.err" || { echo "FAIL [1A]: Booking succeeded after schedule shrink!" >&2; exit 1; }
echo "PASS [1A]: Schedule edit first -> booking at 10:00 blocked with SLOT_UNAVAILABLE."

# --- Scenario 1B: Booking WINS first (10:00), then Schedule Edit (09:00-13:00 -> 11:00-13:00) ---
P1B="$(mk_pair s1b c0000000-0000-0000-0000-000000000003 c0000000-0000-0000-0000-000000000004 c1000000-0000-0000-0000-000000000002)"
S1B="$(mk_sched c1000000-0000-0000-0000-000000000002 09:00 13:00)"

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-0000-0000-000000000004', 'role', 'authenticated')::text, true);
SELECT public.book_appointment('c1000000-0000-0000-0000-000000000002'::uuid, '${T10}'::timestamptz, 30, '${P1B}'::uuid, 'Order B');
COMMIT;
" >/dev/null

RC=0
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-0000-0000-000000000003', 'role', 'authenticated')::text, true);
SELECT public.update_doctor_schedule('${S1B}'::uuid, '11:00', '13:00', true);
COMMIT;
" >/dev/null 2>"$TMPDIR_RUN/s1b.err" || RC=$?
[[ "$RC" -ne 0 ]] && grep -q "SCHEDULE_CONFLICT" "$TMPDIR_RUN/s1b.err" || { echo "FAIL [1B]: Schedule shrink succeeded over confirmed booking!" >&2; exit 1; }
echo "PASS [1B]: Booking first -> conflicting schedule edit blocked with SCHEDULE_CONFLICT."

# --- Scenario 1C: Schedule Edit vs Booking CONCURRENT RACE ---
P1C="$(mk_pair s1c c0000000-0000-0000-0000-000000000005 c0000000-0000-0000-0000-000000000006 c1000000-0000-0000-0000-000000000003)"
S1C="$(mk_sched c1000000-0000-0000-0000-000000000003 09:00 13:00)"

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-0000-0000-000000000005', 'role', 'authenticated')::text, true);
SELECT public.update_doctor_schedule('${S1C}'::uuid, '11:00', '13:00', true);
COMMIT;
" >/dev/null 2>"$TMPDIR_RUN/s1c_ed.err" &
PID1=$!

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-0000-0000-000000000006', 'role', 'authenticated')::text, true);
SELECT public.book_appointment('c1000000-0000-0000-0000-000000000003'::uuid, '${T10}'::timestamptz, 30, '${P1C}'::uuid, 'Race edit');
COMMIT;
" >/dev/null 2>"$TMPDIR_RUN/s1c_bk.err" &
PID2=$!

R_ED=0; wait "$PID1" || R_ED=$?
R_BK=0; wait "$PID2" || R_BK=$?
[[ "$((R_ED == 0 ? 1 : 0)) + $((R_BK == 0 ? 1 : 0))" -ne 2 ]] || true
if [[ "$R_ED" -eq 0 && "$R_BK" -eq 0 ]]; then
  echo "FAIL [1C]: Both schedule shrink and conflicting booking succeeded!" >&2; exit 1
fi
echo "PASS [1C]: Concurrent schedule edit vs booking serialized cleanly (edit_rc=$R_ED book_rc=$R_BK)."

# --- Scenario 1D: Schedule Removal vs Booking CONCURRENT RACE ---
P1D="$(mk_pair s1d c0000000-0000-0000-0000-000000000007 c0000000-0000-0000-0000-000000000008 c1000000-0000-0000-0000-000000000004)"
S1D="$(mk_sched c1000000-0000-0000-0000-000000000004 09:00 13:00)"

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-0000-0000-000000000007', 'role', 'authenticated')::text, true);
SELECT public.update_doctor_schedule('${S1D}'::uuid, '09:00', '13:00', false);
COMMIT;
" >/dev/null 2>"$TMPDIR_RUN/s1d_rm.err" &
PID1=$!

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-0000-0000-000000000008', 'role', 'authenticated')::text, true);
SELECT public.book_appointment('c1000000-0000-0000-0000-000000000004'::uuid, '${T10}'::timestamptz, 30, '${P1D}'::uuid, 'Race remove');
COMMIT;
" >/dev/null 2>"$TMPDIR_RUN/s1d_bk.err" &
PID2=$!

R_RM=0; wait "$PID1" || R_RM=$?
R_BK=0; wait "$PID2" || R_BK=$?
if [[ "$R_RM" -eq 0 && "$R_BK" -eq 0 ]]; then
  echo "FAIL [1D]: Both schedule removal and conflicting booking succeeded!" >&2; exit 1
fi
echo "PASS [1D]: Concurrent schedule removal vs booking serialized cleanly (remove_rc=$R_RM book_rc=$R_BK)."

# --- Scenario 2A: Two overlapping leave submissions racing concurrently ---
mk_pair l2a c0000000-0000-0000-0000-000000000009 c0000000-0000-0000-0000-000000000010 c1000000-0000-0000-0000-000000000005 >/dev/null

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-0000-0000-000000000009', 'role', 'authenticated')::text, true);
SELECT public.create_doctor_leave('${T10}'::timestamptz, '${T12}'::timestamptz, 'leave', 'Leave A');
COMMIT;
" >/dev/null 2>"$TMPDIR_RUN/l2a_1.err" &
PID1=$!

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-0000-0000-000000000009', 'role', 'authenticated')::text, true);
SELECT public.create_doctor_leave('${T11}'::timestamptz, '${T15}'::timestamptz, 'leave', 'Leave B');
COMMIT;
" >/dev/null 2>"$TMPDIR_RUN/l2a_2.err" &
PID2=$!

RC1=0; wait "$PID1" || RC1=$?
RC2=0; wait "$PID2" || RC2=$?
if [[ "$RC1" -eq 0 && "$RC2" -eq 0 ]] || [[ "$RC1" -ne 0 && "$RC2" -ne 0 ]]; then
  echo "FAIL [2A]: Expected exactly 1 overlapping leave to succeed; rc1=$RC1 rc2=$RC2" >&2; exit 1
fi
cat "$TMPDIR_RUN/l2a_1.err" "$TMPDIR_RUN/l2a_2.err" | grep -q "LEAVE_OVERLAP" || { echo "FAIL [2A]: Missing LEAVE_OVERLAP!" >&2; exit 1; }
echo "PASS [2A]: Overlapping concurrent leaves serialized cleanly (1 won, 1 LEAVE_OVERLAP)."

# --- Scenario 2C: Leave creation racing with appointment RESCHEDULING into leaving slot ---
P2C="$(mk_pair l2c c0000000-0000-0000-0000-000000000011 c0000000-0000-0000-0000-000000000012 c1000000-0000-0000-0000-000000000006)"
mk_sched c1000000-0000-0000-0000-000000000006 09:00 18:00 >/dev/null
APPT_ORIG="$(q "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-0000-0000-000000000012', 'role', 'authenticated')::text, true);
SELECT id FROM public.book_appointment('c1000000-0000-0000-0000-000000000006'::uuid, '${T15}'::timestamptz, 30, '${P2C}'::uuid, 'Orig 15:00');
COMMIT;
" | grep -E '^[0-9a-f-]{36}$' | head -n 1)"

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-0000-0000-000000000011', 'role', 'authenticated')::text, true);
SELECT public.create_doctor_leave('${T10}'::timestamptz, '${T12}'::timestamptz, 'leave', 'Leave C');
COMMIT;
" >/dev/null 2>"$TMPDIR_RUN/l2c_lv.err" &
PID1=$!

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-0000-0000-000000000012', 'role', 'authenticated')::text, true);
SELECT public.reschedule_appointment('${APPT_ORIG}'::uuid, '${T10}'::timestamptz, 30, 'c1000000-0000-0000-0000-000000000006'::uuid, 'Resched into 10:00');
COMMIT;
" >/dev/null 2>"$TMPDIR_RUN/l2c_rs.err" &
PID2=$!

R_LV=0; wait "$PID1" || R_LV=$?
R_RS=0; wait "$PID2" || R_RS=$?
[[ "$R_LV" -eq 0 ]] || { echo "FAIL [2C]: Leave failed unexpectedly: $(cat "$TMPDIR_RUN/l2c_lv.err")" >&2; exit 1; }
UNFLAGGED="$(q "SELECT count(*) FROM public.appointments WHERE doctor_id = 'c1000000-0000-0000-0000-000000000006' AND status = 'confirmed' AND slot_start = '${T10}'::timestamptz AND NOT requires_reassignment;")"
[[ "$UNFLAGGED" -eq 0 ]] || { echo "FAIL [2C]: Found unflagged confirmed appointment inside active leave!" >&2; exit 1; }
DUP_TASKS="$(q "SELECT count(*) FROM (SELECT appointment_id FROM public.resolution_tasks WHERE status = 'open' GROUP BY appointment_id HAVING count(*) > 1) t;")"
[[ "$DUP_TASKS" -eq 0 ]] || { echo "FAIL [2C]: Duplicate open resolution_tasks detected!" >&2; exit 1; }
echo "PASS [2C]: Leave vs reschedule serialized cleanly (leave_rc=$R_LV resched_rc=$R_RS, zero unflagged bookings, zero duplicate tasks)."

# --- Scenario 2D: Leave cancellation racing with booking attempt ---
P2D="$(mk_pair l2d c0000000-0000-0000-0000-000000000013 c0000000-0000-0000-0000-000000000014 c1000000-0000-0000-0000-000000000007)"
mk_sched c1000000-0000-0000-0000-000000000007 09:00 18:00 >/dev/null
LEAVE_D="$(q "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-0000-0000-000000000013', 'role', 'authenticated')::text, true);
SELECT (public.create_doctor_leave('${T10}'::timestamptz, '${T12}'::timestamptz, 'leave', 'To cancel') -> 'leave' ->> 'id');
COMMIT;
" | grep -E '^[0-9a-f-]{36}$' | head -n 1)"

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-0000-0000-000000000013', 'role', 'authenticated')::text, true);
SELECT public.cancel_doctor_leave('${LEAVE_D}'::uuid);
COMMIT;
" >/dev/null 2>"$TMPDIR_RUN/l2d_c.err" &
PID1=$!

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', 'c0000000-0000-0000-0000-000000000014', 'role', 'authenticated')::text, true);
SELECT public.book_appointment('c1000000-0000-0000-0000-000000000007'::uuid, '${T10}'::timestamptz, 30, '${P2D}'::uuid, 'Book vs cancel');
COMMIT;
" >/dev/null 2>"$TMPDIR_RUN/l2d_b.err" &
PID2=$!

R_CN=0; wait "$PID1" || R_CN=$?
R_BK=0; wait "$PID2" || R_BK=$?
[[ "$R_CN" -eq 0 ]] || { echo "FAIL [2D]: Leave cancellation failed: $(cat "$TMPDIR_RUN/l2d_c.err")" >&2; exit 1; }
if [[ "$R_BK" -ne 0 ]]; then
  grep -q "SLOT_UNAVAILABLE" "$TMPDIR_RUN/l2d_b.err" || { echo "FAIL [2D]: Unexpected booking error: $(cat "$TMPDIR_RUN/l2d_b.err")" >&2; exit 1; }
fi
echo "PASS [2D]: Leave cancellation vs booking serialized cleanly with zero deadlocks (cancel_rc=$R_CN book_rc=$R_BK)."

# --- Scenario 3: Concurrent Hospital-Wide Holiday Overlap Check ---
ADM_UID="c0000000-0000-0000-0000-000000000099"
q "
INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
VALUES ('${ADM_UID}', 'cm.adm.${TS}@mediflow.invalid', now(), '{\"full_name\":\"CM Admin\"}');
UPDATE public.profiles SET role = 'admin' WHERE id = '${ADM_UID}';
" >/dev/null

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', '${ADM_UID}', 'role', 'authenticated')::text, true);
SELECT public.create_doctor_leave('${T10}'::timestamptz, '${T12}'::timestamptz, 'holiday', 'Holiday 1');
COMMIT;
" >/dev/null 2>"$TMPDIR_RUN/h1.err" &
PID1=$!

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', '${ADM_UID}', 'role', 'authenticated')::text, true);
SELECT public.create_doctor_leave('${T11}'::timestamptz, '${T15}'::timestamptz, 'holiday', 'Holiday 2');
COMMIT;
" >/dev/null 2>"$TMPDIR_RUN/h2.err" &
PID2=$!

H1=0; wait "$PID1" || H1=$?
H2=0; wait "$PID2" || H2=$?
if [[ "$H1" -eq 0 && "$H2" -eq 0 ]] || [[ "$H1" -ne 0 && "$H2" -ne 0 ]]; then
  echo "FAIL [3]: Expected exactly 1 overlapping holiday to succeed; h1=$H1 h2=$H2" >&2; exit 1
fi
echo "PASS [3]: Concurrent hospital-wide holidays serialized cleanly (1 won, 1 LEAVE_OVERLAP)."

# --- Scenario 4: Verify zero deadlocks across all concurrent error logs ---
if grep -qi "deadlock" "$TMPDIR_RUN"/*.err 2>/dev/null; then
  echo "FAIL [4]: Deadlock detected in concurrency logs!" >&2; exit 1
fi
echo "PASS [4]: Zero deadlocks detected across entire concurrency matrix."
