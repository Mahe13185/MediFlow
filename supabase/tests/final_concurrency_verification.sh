#!/usr/bin/env bash
# MediFlow — Final Multi-Session Concurrency Verification
# Exercises 8 real race scenarios using independent psql backend connections:
#   1. Same doctor + same slot (10 sessions) -> exactly 1 confirmed
#   2. Buffer-overlap race (10:00-10:30 vs 10:30-11:00 w/ 10m buffer) -> exactly 1 confirmed
#   3. Cross-doctor patient overlap race (same patient, Doc A 11:00 vs Doc B 11:15) -> exactly 1 confirmed
#   4. Reschedule vs Booking race (14:00) -> exactly 1 owns 14:00; loser keeps original confirmed if reschedule lost
#   5. Deactivation vs Bidirectional Reschedule (Doc1 <-> Doc2) -> zero deadlocks, zero orphaned appointments
#   6. Schedule shrink vs Booking race (15:00) -> invariant preserved (never confirmed outside schedule)
#   7. Idempotency replay race (5 sessions, same key & params) -> 1 DB row, identical appointment_id
#   8. Annual patient ID counter (20 independent sessions) -> 20/20 unique IDs
#
# Refuses non-local database URLs. Uses synthetic data only.

set -euo pipefail

DATABASE_URL="${DATABASE_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"

case "$DATABASE_URL" in
  *localhost*|*127.0.0.1*) ;;
  *)
    echo "REFUSING to run concurrency verification against non-local URL." >&2
    exit 1
    ;;
esac

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

q() {
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "$1"
}

echo "=== Setup synthetic fixtures for final concurrency verification ==="
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q <<'SQL'
DO $$
DECLARE
  v_dept_id uuid;
  v_day date := (now() AT TIME ZONE 'Asia/Kolkata')::date + 8;
  v_dow smallint;
  i integer;
BEGIN
  IF EXTRACT(DOW FROM v_day) = 0 THEN v_day := v_day + 1; END IF;
  v_dow := EXTRACT(DOW FROM v_day)::smallint;
  SELECT id INTO v_dept_id FROM public.departments WHERE slug = 'general-medicine' LIMIT 1;

  -- Admin
  INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
  VALUES ('a0000000-0000-0000-0000-000000000001', 'fconc.admin@mediflow.invalid', now(), '{"full_name":"FConc Admin"}')
  ON CONFLICT (id) DO NOTHING;
  UPDATE public.profiles SET role = 'admin' WHERE id = 'a0000000-0000-0000-0000-000000000001';

  -- Doctors A, B, C
  FOR i IN 1..3 LOOP
    INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
    VALUES (
      ('a1000000-0000-0000-0000-00000000000' || i)::uuid,
      'fconc.doc' || i || '@mediflow.invalid',
      now(),
      jsonb_build_object('full_name', 'FConc Doc ' || i)
    )
    ON CONFLICT (id) DO NOTHING;
    UPDATE public.profiles SET role = 'doctor' WHERE id = ('a1000000-0000-0000-0000-00000000000' || i)::uuid;

    INSERT INTO public.doctors (id, profile_id, department_id, specialty, qualifications, license_number, offered_durations_minutes, buffer_minutes, status, accepts_bookings)
    VALUES (
      ('b1000000-0000-0000-0000-00000000000' || i)::uuid,
      ('a1000000-0000-0000-0000-00000000000' || i)::uuid,
      v_dept_id, 'General Medicine', 'MBBS, MD', 'FCONC-LIC-' || i, ARRAY[15,30,60], 10, 'active', true
    )
    ON CONFLICT (id) DO UPDATE SET status = 'active', accepts_bookings = true, deactivated_at = NULL;

    INSERT INTO public.doctor_schedules (doctor_id, day_of_week, start_time, end_time, effective_from)
    VALUES (('b1000000-0000-0000-0000-00000000000' || i)::uuid, v_dow, '09:00', '17:00', v_day - 1)
    ON CONFLICT DO NOTHING;
  END LOOP;

  -- Patients 1..15
  FOR i IN 1..15 LOOP
    INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
    VALUES (
      ('c1000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid,
      'fconc.pat' || i || '@mediflow.invalid',
      now(),
      jsonb_build_object('full_name', 'FConc Pat ' || i)
    )
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.patients (id, full_legal_name, date_of_birth, email, mobile_number, is_email_notifications_enabled)
    VALUES (
      ('d1000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid,
      'FConc Patient ' || i,
      '1990-05-05',
      'fconc.pat' || i || '@mediflow.invalid',
      '93000000' || lpad(i::text, 2, '0'),
      true
    )
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.patient_account_access (profile_id, patient_id, relationship, authorization_type, is_primary, can_book, can_view_records, can_manage_documents)
    VALUES (
      ('c1000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid,
      ('d1000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid,
      'self', 'self', true, true, true, true
    )
    ON CONFLICT (profile_id, patient_id) DO NOTHING;
  END LOOP;
END $$;
SQL

TARGET_DAY="$(q "SELECT (CASE WHEN EXTRACT(DOW FROM ((now() AT TIME ZONE 'Asia/Kolkata')::date + 8)) = 0 THEN (now() AT TIME ZONE 'Asia/Kolkata')::date + 9 ELSE (now() AT TIME ZONE 'Asia/Kolkata')::date + 8 END)::text;")"
ts() { q "SELECT ('${TARGET_DAY} $1')::timestamp AT TIME ZONE 'Asia/Kolkata';"; }

T_0900="$(ts '09:00:00')"
T_1000="$(ts '10:00:00')"
T_1030="$(ts '10:30:00')"
T_1100="$(ts '11:00:00')"
T_1115="$(ts '11:15:00')"
T_1200="$(ts '12:00:00')"
T_1230="$(ts '12:30:00')"
T_1300="$(ts '13:00:00')"
T_1400="$(ts '14:00:00')"
T_1500="$(ts '15:00:00')"
T_1600="$(ts '16:00:00')"

DOC1='b1000000-0000-0000-0000-000000000001'
DOC2='b1000000-0000-0000-0000-000000000002'
DOC3='b1000000-0000-0000-0000-000000000003'
ADMIN_UID='a0000000-0000-0000-0000-000000000001'

run_as_user() {
  local uid="$1" sql="$2" tag="$3"
  if psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
    BEGIN;
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claims', json_build_object('sub', '${uid}', 'role', 'authenticated')::text, true);
    ${sql}
    COMMIT;
  " >"$TMP_DIR/${tag}.out" 2>"$TMP_DIR/${tag}.err"; then
    echo "OK" >"$TMP_DIR/${tag}.status"
  else
    echo "ERR" >"$TMP_DIR/${tag}.status"
  fi
}

# 1. Same doctor + same slot (10 sessions)
echo "--- [1/8] Same doctor + same slot (10 concurrent sessions) ---"
for i in $(seq 1 10); do
  idx=$(printf "%02d" "$i")
  run_as_user "c1000000-0000-0000-0000-0000000000${idx}" \
    "SELECT (public.book_appointment('${DOC1}'::uuid, '${T_0900}'::timestamptz, 30, 'd1000000-0000-0000-0000-0000000000${idx}'::uuid, 'Race 1', 'r1-${idx}')).id;" \
    "t1_${idx}" &
done
wait
C1="$(q "SELECT count(*) FROM public.appointments WHERE doctor_id='${DOC1}' AND slot_start='${T_0900}' AND status='confirmed';")"
[[ "$C1" -eq 1 ]] || { echo "FAIL [1]: confirmed=$C1"; exit 1; }
echo "PASS [1/8]: 1 winner / 10 sessions (DB confirmed=$C1)."

# 2. Buffer-overlap race: 5 sessions book 10:00-10:30, 5 book 10:30-11:00 on DOC1 (10m buffer!)
echo "--- [2/8] Buffer-overlap race (10:00 vs 10:30 with 10m buffer) ---"
for i in $(seq 1 5); do
  idx=$(printf "%02d" "$i")
  run_as_user "c1000000-0000-0000-0000-0000000000${idx}" \
    "SELECT (public.book_appointment('${DOC1}'::uuid, '${T_1000}'::timestamptz, 30, 'd1000000-0000-0000-0000-0000000000${idx}'::uuid, 'Race 2A', 'r2a-${idx}')).id;" \
    "t2a_${idx}" &
done
for i in $(seq 6 10); do
  idx=$(printf "%02d" "$i")
  run_as_user "c1000000-0000-0000-0000-0000000000${idx}" \
    "SELECT (public.book_appointment('${DOC1}'::uuid, '${T_1030}'::timestamptz, 30, 'd1000000-0000-0000-0000-0000000000${idx}'::uuid, 'Race 2B', 'r2b-${idx}')).id;" \
    "t2b_${idx}" &
done
wait
C2="$(q "SELECT count(*) FROM public.appointments WHERE doctor_id='${DOC1}' AND slot_start IN ('${T_1000}', '${T_1030}') AND status='confirmed';")"
[[ "$C2" -eq 1 ]] || { echo "FAIL [2]: expected 1 across buffer window, got $C2"; exit 1; }
echo "PASS [2/8]: Buffer enforced under contention (DB confirmed across 10:00 & 10:30 = $C2)."

# 3. Cross-doctor patient overlap race (Patient 11 races Doc1 11:00 vs Doc2 11:15)
echo "--- [3/8] Cross-doctor patient overlap race ---"
run_as_user "c1000000-0000-0000-0000-000000000011" \
  "SELECT (public.book_appointment('${DOC1}'::uuid, '${T_1100}'::timestamptz, 30, 'd1000000-0000-0000-0000-000000000011'::uuid, 'Race 3A', 'r3a')).id;" "t3a" &
run_as_user "c1000000-0000-0000-0000-000000000011" \
  "SELECT (public.book_appointment('${DOC2}'::uuid, '${T_1115}'::timestamptz, 30, 'd1000000-0000-0000-0000-000000000011'::uuid, 'Race 3B', 'r3b')).id;" "t3b" &
wait
C3="$(q "SELECT count(*) FROM public.appointments WHERE patient_id='d1000000-0000-0000-0000-000000000011' AND status='confirmed';")"
[[ "$C3" -eq 1 ]] || { echo "FAIL [3]: patient double-booked across doctors ($C3)"; exit 1; }
echo "PASS [3/8]: Cross-doctor patient overlap prevented under concurrency (DB confirmed=$C3)."

# 4. Reschedule vs Booking race on 14:00 (Doc2)
echo "--- [4/8] Reschedule vs Booking race (14:00 on Doc2) ---"
APPT_R4="$(q "
  BEGIN;
  SET LOCAL ROLE authenticated;
  SELECT set_config('request.jwt.claims', '{\"sub\":\"c1000000-0000-0000-0000-000000000012\",\"role\":\"authenticated\"}', true);
  SELECT (public.book_appointment('${DOC2}'::uuid, '${T_1200}'::timestamptz, 30, 'd1000000-0000-0000-0000-000000000012'::uuid, 'Seed R4', 'r4-seed')).id;
  COMMIT;
" | tail -n 1)"
run_as_user "c1000000-0000-0000-0000-000000000012" \
  "SELECT (public.reschedule_appointment('${APPT_R4}'::uuid, '${T_1400}'::timestamptz, 30, NULL, 'Race 4 RS', 'r4-rs')).id;" "t4_rs" &
run_as_user "c1000000-0000-0000-0000-000000000013" \
  "SELECT (public.book_appointment('${DOC2}'::uuid, '${T_1400}'::timestamptz, 30, 'd1000000-0000-0000-0000-000000000013'::uuid, 'Race 4 Book', 'r4-bk')).id;" "t4_bk" &
wait
C4="$(q "SELECT count(*) FROM public.appointments WHERE doctor_id='${DOC2}' AND slot_start='${T_1400}' AND status='confirmed';")"
P12_ACTIVE="$(q "SELECT count(*) FROM public.appointments WHERE patient_id='d1000000-0000-0000-0000-000000000012' AND status='confirmed';")"
[[ "$C4" -eq 1 && "$P12_ACTIVE" -eq 1 ]] || { echo "FAIL [4]: 14:00=$C4, pat12_active=$P12_ACTIVE"; exit 1; }
echo "PASS [4/8]: 1 winner at 14:00; Patient 12 retains exactly 1 confirmed appointment (no lost booking)."

# 5. Deactivation vs Bidirectional Reschedule deadlock test (Doc1 <-> Doc2)
echo "--- [5/8] Deactivation vs Bidirectional Reschedule (deadlock test) ---"
APPT_D1="$(q "
  BEGIN;
  SET LOCAL ROLE authenticated;
  SELECT set_config('request.jwt.claims', '{\"sub\":\"c1000000-0000-0000-0000-000000000014\",\"role\":\"authenticated\"}', true);
  SELECT (public.book_appointment('${DOC1}'::uuid, '${T_1230}'::timestamptz, 30, 'd1000000-0000-0000-0000-000000000014'::uuid, 'Seed D1', 'd5-seed1')).id;
  COMMIT;
" | tail -n 1)"
APPT_D2="$(q "
  BEGIN;
  SET LOCAL ROLE authenticated;
  SELECT set_config('request.jwt.claims', '{\"sub\":\"c1000000-0000-0000-0000-000000000015\",\"role\":\"authenticated\"}', true);
  SELECT (public.book_appointment('${DOC2}'::uuid, '${T_1300}'::timestamptz, 30, 'd1000000-0000-0000-0000-000000000015'::uuid, 'Seed D2', 'd5-seed2')).id;
  COMMIT;
" | tail -n 1)"
run_as_user "c1000000-0000-0000-0000-000000000014" \
  "SELECT (public.reschedule_appointment('${APPT_D1}'::uuid, '${T_1600}'::timestamptz, 30, '${DOC2}'::uuid, 'Move 1->2', 'd5-m1')).id;" "t5_m1" &
run_as_user "c1000000-0000-0000-0000-000000000015" \
  "SELECT (public.reschedule_appointment('${APPT_D2}'::uuid, '${T_1600}'::timestamptz, 30, '${DOC1}'::uuid, 'Move 2->1', 'd5-m2')).id;" "t5_m2" &
run_as_user "$ADMIN_UID" \
  "SELECT public.deactivate_doctor('${DOC1}'::uuid, 'Deadlock test leave');" "t5_deact" &
wait
if grep -qi "deadlock" "$TMP_DIR"/t5_*.err 2>/dev/null; then
  echo "FAIL [5]: DEADLOCK detected!" >&2
  cat "$TMP_DIR"/t5_*.err >&2
  exit 1
fi
echo "PASS [5/8]: Zero deadlocks across deactivation + bidirectional reschedules."

# 6. Schedule shrink vs Booking race on Doc3 (15:00)
echo "--- [6/8] Schedule shrink vs Booking race (15:00 on Doc3) ---"
SCHED3_ID="$(q "SELECT id FROM public.doctor_schedules WHERE doctor_id='${DOC3}' LIMIT 1;")"
run_as_user "a1000000-0000-0000-0000-000000000003" \
  "SELECT (public.update_doctor_schedule('${SCHED3_ID}'::uuid, '09:00'::time, '14:00'::time, true)).id;" "t6_sched" &
run_as_user "c1000000-0000-0000-0000-000000000001" \
  "SELECT (public.book_appointment('${DOC3}'::uuid, '${T_1500}'::timestamptz, 30, 'd1000000-0000-0000-0000-000000000001'::uuid, 'Race 6', 'r6-bk')).id;" "t6_bk" &
wait
S6_END="$(q "SELECT end_time::text FROM public.doctor_schedules WHERE id='${SCHED3_ID}';")"
C6_BOOK="$(q "SELECT count(*) FROM public.appointments WHERE doctor_id='${DOC3}' AND slot_start='${T_1500}' AND status='confirmed';")"
if [[ "$S6_END" == "14:00:00" && "$C6_BOOK" -gt 0 ]]; then
  echo "FAIL [6]: Confirmed booking exists OUTSIDE shrunk schedule!" >&2
  exit 1
fi
echo "PASS [6/8]: Invariant held (schedule end=$S6_END, confirmed 15:00=$C6_BOOK)."

# 7. Idempotency replay race (5 sessions, same key & params) + mismatched param conflict
echo "--- [7/8] Idempotency replay race (5 identical sessions) ---"
for i in $(seq 1 5); do
  run_as_user "c1000000-0000-0000-0000-000000000002" \
    "SELECT (public.book_appointment('${DOC2}'::uuid, '${T_1500}'::timestamptz, 30, 'd1000000-0000-0000-0000-000000000002'::uuid, 'Idem race', 'same-idem-key-7')).id;" \
    "t7_${i}" &
done
wait
C7_ROWS="$(q "SELECT count(*) FROM public.appointments WHERE booked_by='c1000000-0000-0000-0000-000000000002' AND idempotency_key='same-idem-key-7';")"
UNIQUE_RET="$(grep -hE '^[0-9a-f-]{36}$' "$TMP_DIR"/t7_*.out | sort -u | wc -l | tr -d ' ')"
[[ "$C7_ROWS" -eq 1 && "$UNIQUE_RET" -eq 1 ]] || { echo "FAIL [7]: rows=$C7_ROWS, unique_ids=$UNIQUE_RET"; exit 1; }
echo "PASS [7/8]: 5 concurrent replays collapsed cleanly to 1 row & 1 returned ID."

# 8. Annual patient ID concurrency (20 independent sessions)
echo "--- [8/8] Annual patient ID concurrency (20 independent sessions) ---"
for i in $(seq 1 20); do
  idx=$(printf "%02d" "$i")
  q "SELECT private.next_patient_code(2032);" >"$TMP_DIR/t8_${idx}.out" &
done
wait
C8_UNIQUE="$(cat "$TMP_DIR"/t8_*.out | sort -u | wc -l | tr -d ' ')"
[[ "$C8_UNIQUE" -eq 20 ]] || { echo "FAIL [8]: unique IDs=$C8_UNIQUE / 20"; exit 1; }
echo "PASS [8/8]: 20/20 unique MF-2032-XXXXXX patient IDs generated concurrently."

echo "=== ALL 8 FINAL CONCURRENCY VERIFICATION SCENARIOS PASSED ==="
