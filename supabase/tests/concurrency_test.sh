#!/usr/bin/env bash
# MediFlow Phase 3 Milestone 2 — Independent Multi-Session Concurrency Test
# Tests:
#   1. 10 concurrent booking sessions targeting the SAME doctor + SAME slot -> EXACTLY 1 succeeds.
#   2. 10 concurrent calls to private.next_patient_code(2031) -> 10 UNIQUE sequential IDs.
#
# Usage:
#   DATABASE_URL="postgresql://..." bash supabase/tests/concurrency_test.sh

set -euo pipefail

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "ERROR: Set DATABASE_URL to your LOCAL disposable PostgreSQL database." >&2
  exit 1
fi

case "$DATABASE_URL" in
  *localhost*|*127.0.0.1*) ;;
  *)
    echo "REFUSING to run concurrency test against non-local database URL." >&2
    exit 1
    ;;
esac

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "--- Setup synthetic concurrency fixtures ---"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q <<'SQL'
DO $$
DECLARE
  v_dept_id uuid;
  v_day date := (now() AT TIME ZONE 'Asia/Kolkata')::date + 6;
  v_dow smallint;
  i integer;
BEGIN
  IF EXTRACT(DOW FROM v_day) = 0 THEN v_day := v_day + 1; END IF;
  v_dow := EXTRACT(DOW FROM v_day)::smallint;
  SELECT id INTO v_dept_id FROM public.departments WHERE slug = 'general-medicine' LIMIT 1;

  INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
  VALUES ('90000000-0000-0000-0000-000000000001', 'conc.doc@mediflow.invalid', now(), '{"full_name":"Conc Doc"}')
  ON CONFLICT (id) DO NOTHING;
  UPDATE public.profiles SET role = 'doctor' WHERE id = '90000000-0000-0000-0000-000000000001';

  INSERT INTO public.doctors (id, profile_id, department_id, specialty, qualifications, license_number, offered_durations_minutes, buffer_minutes)
  VALUES ('91000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000001', v_dept_id, 'General Medicine', 'MBBS', 'CONC-LIC-001', ARRAY[30], 10)
  ON CONFLICT (id) DO NOTHING;

  DELETE FROM public.appointments WHERE doctor_id = '91000000-0000-0000-0000-000000000001';
  DELETE FROM public.doctor_schedules WHERE doctor_id = '91000000-0000-0000-0000-000000000001';
  INSERT INTO public.doctor_schedules (doctor_id, day_of_week, start_time, end_time, effective_from)
  VALUES ('91000000-0000-0000-0000-000000000001', v_dow, '09:00', '17:00', v_day - 1);

  FOR i IN 1..10 LOOP
    INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
    VALUES (
      ('92000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid,
      'conc.pat' || i || '@mediflow.invalid',
      now(),
      jsonb_build_object('full_name', 'Conc Pat ' || i)
    )
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.patients (id, full_legal_name, date_of_birth, email, mobile_number, is_email_notifications_enabled)
    VALUES (
      ('93000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid,
      'Conc Patient ' || i,
      '1990-01-01',
      'conc.pat' || i || '@mediflow.invalid',
      '92000000' || lpad(i::text, 2, '0'),
      true
    )
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.patient_account_access (profile_id, patient_id, relationship, authorization_type, is_primary, can_book, can_view_records, can_manage_documents)
    VALUES (
      ('92000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid,
      ('93000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid,
      'self', 'self', true, true, true, true
    )
    ON CONFLICT (profile_id, patient_id) DO NOTHING;
  END LOOP;
END $$;
SQL

TARGET_SLOT="$(psql "$DATABASE_URL" -Atc "SELECT ((CASE WHEN EXTRACT(DOW FROM ((now() AT TIME ZONE 'Asia/Kolkata')::date + 6)) = 0 THEN (now() AT TIME ZONE 'Asia/Kolkata')::date + 7 ELSE (now() AT TIME ZONE 'Asia/Kolkata')::date + 6 END)::text || ' 11:00:00')::timestamp AT TIME ZONE 'Asia/Kolkata';")"

echo "--- Test 1: 10 independent sessions racing for $TARGET_SLOT ---"
for i in $(seq 1 10); do
  idx=$(printf "%02d" "$i")
  (
    if psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "
      SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claims', json_build_object('sub', '92000000-0000-0000-0000-0000000000${idx}', 'role', 'authenticated')::text, true);
      SELECT (public.book_appointment(
        '91000000-0000-0000-0000-000000000001'::uuid,
        '${TARGET_SLOT}'::timestamptz,
        30,
        '93000000-0000-0000-0000-0000000000${idx}'::uuid,
        'Concurrency race',
        'conc-key-${idx}'
      )).appointment_code;
    " >"$TMP_DIR/book_${idx}.out" 2>"$TMP_DIR/book_${idx}.err"; then
      echo "OK" >"$TMP_DIR/book_${idx}.status"
    else
      echo "ERR" >"$TMP_DIR/book_${idx}.status"
    fi
  ) &
done
wait

OK_COUNT=$(grep -l "^OK$" "$TMP_DIR"/book_*.status | wc -l | tr -d ' ')
ERR_COUNT=$(grep -l "^ERR$" "$TMP_DIR"/book_*.status | wc -l | tr -d ' ')
DB_ROWS=$(psql "$DATABASE_URL" -Atc "SELECT count(*) FROM public.appointments WHERE doctor_id = '91000000-0000-0000-0000-000000000001' AND status = 'confirmed';")

echo "Booking race results: OK=$OK_COUNT, ERR=$ERR_COUNT, DB confirmed rows=$DB_ROWS"
if [[ "$OK_COUNT" -ne 1 || "$ERR_COUNT" -ne 9 || "$DB_ROWS" -ne 1 ]]; then
  echo "FAIL: Expected exactly 1 successful booking!" >&2
  cat "$TMP_DIR"/book_*.err >&2
  exit 1
fi
echo "PASS [CONC-BOOK]: Exactly 1 of 10 concurrent sessions won the slot."

echo "--- Test 2: 10 independent sessions calling private.next_patient_code(2031) ---"
for i in $(seq 1 10); do
  idx=$(printf "%02d" "$i")
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "SELECT private.next_patient_code(2031);" >"$TMP_DIR/id_${idx}.out" &
done
wait

UNIQUE_IDS=$(cat "$TMP_DIR"/id_*.out | sort -u | wc -l | tr -d ' ')
echo "Generated unique patient IDs: $UNIQUE_IDS / 10"
if [[ "$UNIQUE_IDS" -ne 10 ]]; then
  echo "FAIL: Duplicate patient IDs generated under concurrency!" >&2
  cat "$TMP_DIR"/id_*.out >&2
  exit 1
fi
echo "PASS [CONC-ID]: 10/10 unique MF-2031-XXXXXX IDs generated concurrently."
