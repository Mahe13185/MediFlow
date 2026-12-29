-- MediFlow Phase 3 Milestone 2 — Critical Business Constraints Test Suite
-- Tests:
--   1. Doctor overlap prevention (including 10-minute default buffer)
--   2. Cross-doctor patient overlap prevention (actual visit window, independent of buffer)
--   3. Different doctors accepting simultaneous appointments
--   4. Annual patient_code generation & reset (MF-YYYY-000001)
--   5. Chain-wide max 2 patient-initiated reschedules (A -> B -> C allowed; C -> D blocked)
--   6. Conflicting doctor schedule edits blocked while confirmed appointments exist
--   7. Deactivated doctors cannot receive new bookings + creates resolution_tasks
--   8. Cancelled appointments suppress pending 24h reminders + email both parties
--
-- Usage:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/business_constraints_test.sql

BEGIN;

DO $$
DECLARE
  v_admin_uid uuid := '11000000-0000-0000-0000-000000000001';
  v_doc1_uid  uuid := '11000000-0000-0000-0000-000000000002';
  v_doc2_uid  uuid := '11000000-0000-0000-0000-000000000003';
  v_doc3_uid  uuid := '11000000-0000-0000-0000-000000000006';
  v_pat1_uid  uuid := '11000000-0000-0000-0000-000000000004';
  v_pat2_uid  uuid := '11000000-0000-0000-0000-000000000005';
  v_dept_id   uuid;
  v_doc1_id   uuid := '21000000-0000-0000-0000-000000000001';
  v_doc2_id   uuid := '21000000-0000-0000-0000-000000000002';
  v_doc3_id   uuid := '21000000-0000-0000-0000-000000000003';
  v_pat1_id   uuid := '31000000-0000-0000-0000-000000000001';
  v_pat2_id   uuid := '31000000-0000-0000-0000-000000000002';
  v_sched1_id uuid := '41000000-0000-0000-0000-000000000001';
  v_day       date;
  v_dow       smallint;
  v_slot_1000 timestamptz;
  v_slot_1030 timestamptz;
  v_slot_1045 timestamptz;
  v_slot_1130 timestamptz;
  v_slot_1300 timestamptz;
  v_slot_1400 timestamptz;
  v_slot_1500 timestamptz;
  v_a1        public.appointments%ROWTYPE;
  v_a2        public.appointments%ROWTYPE;
  v_a3        public.appointments%ROWTYPE;
  v_err       boolean;
  v_c1        text;
  v_c2        text;
  v_c_next    text;
  v_rem_stat  text;
  v_cancel_em integer;
BEGIN
  SELECT id INTO v_dept_id FROM public.departments WHERE slug = 'general-medicine' LIMIT 1;

  -- Choose a non-Sunday date 5 days ahead (well past 1h lead, within 30d horizon, triggers 24h reminder)
  v_day := (now() AT TIME ZONE 'Asia/Kolkata')::date + 5;
  IF EXTRACT(DOW FROM v_day) = 0 THEN
    v_day := v_day + 1;
  END IF;
  v_dow := EXTRACT(DOW FROM v_day)::smallint;

  v_slot_1000 := (v_day::text || ' 10:00:00')::timestamp AT TIME ZONE 'Asia/Kolkata';
  v_slot_1030 := (v_day::text || ' 10:30:00')::timestamp AT TIME ZONE 'Asia/Kolkata';
  v_slot_1045 := (v_day::text || ' 10:45:00')::timestamp AT TIME ZONE 'Asia/Kolkata';
  v_slot_1130 := (v_day::text || ' 11:30:00')::timestamp AT TIME ZONE 'Asia/Kolkata';
  v_slot_1300 := (v_day::text || ' 13:00:00')::timestamp AT TIME ZONE 'Asia/Kolkata';
  v_slot_1400 := (v_day::text || ' 14:00:00')::timestamp AT TIME ZONE 'Asia/Kolkata';
  v_slot_1500 := (v_day::text || ' 15:00:00')::timestamp AT TIME ZONE 'Asia/Kolkata';

  INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
  VALUES
    (v_admin_uid, 'biz.admin@mediflow.invalid', now(), '{"full_name":"Biz Admin"}'),
    (v_doc1_uid,  'biz.doc1@mediflow.invalid',  now(), '{"full_name":"Biz Doc 1"}'),
    (v_doc2_uid,  'biz.doc2@mediflow.invalid',  now(), '{"full_name":"Biz Doc 2"}'),
    (v_doc3_uid,  'biz.doc3@mediflow.invalid',  now(), '{"full_name":"Biz Doc 3"}'),
    (v_pat1_uid,  'biz.pat1@mediflow.invalid',  now(), '{"full_name":"Biz Pat 1"}'),
    (v_pat2_uid,  'biz.pat2@mediflow.invalid',  now(), '{"full_name":"Biz Pat 2"}');

  UPDATE public.profiles SET role = 'admin' WHERE id = v_admin_uid;
  UPDATE public.profiles SET role = 'doctor' WHERE id IN (v_doc1_uid, v_doc2_uid, v_doc3_uid);

  INSERT INTO public.doctors (id, profile_id, department_id, specialty, qualifications, license_number, offered_durations_minutes, buffer_minutes)
  VALUES
    (v_doc1_id, v_doc1_uid, v_dept_id, 'General Medicine', 'MBBS, MD', 'BIZ-LIC-001', ARRAY[15,30,60], 10),
    (v_doc2_id, v_doc2_uid, v_dept_id, 'General Medicine', 'MBBS, MD', 'BIZ-LIC-002', ARRAY[15,30,60], 10),
    (v_doc3_id, v_doc3_uid, v_dept_id, 'General Medicine', 'MBBS, MD', 'BIZ-LIC-003', ARRAY[15,30,60], 10);

  INSERT INTO public.doctor_schedules (id, doctor_id, day_of_week, start_time, end_time, effective_from)
  VALUES
    (v_sched1_id, v_doc1_id, v_dow, '09:00', '17:00', v_day - 1),
    (gen_random_uuid(), v_doc2_id, v_dow, '09:00', '17:00', v_day - 1),
    (gen_random_uuid(), v_doc3_id, v_dow, '09:00', '17:00', v_day - 1);

  INSERT INTO public.patients (id, full_legal_name, date_of_birth, email, mobile_number, is_email_notifications_enabled)
  VALUES
    (v_pat1_id, 'Biz Patient One', '1991-03-03', 'biz.pat1@mediflow.invalid', '9100000001', true),
    (v_pat2_id, 'Biz Patient Two', '1993-04-04', 'biz.pat2@mediflow.invalid', '9100000002', true);

  INSERT INTO public.patient_account_access (profile_id, patient_id, relationship, authorization_type, is_primary, can_book, can_view_records, can_manage_documents)
  VALUES
    (v_pat1_uid, v_pat1_id, 'self', 'self', true, true, true, true),
    (v_pat2_uid, v_pat2_id, 'self', 'self', true, true, true, true);

  -- 1. Annual patient_code generation & reset
  v_c1 := private.next_patient_code(2028);
  v_c2 := private.next_patient_code(2028);
  v_c_next := private.next_patient_code(2029);
  IF v_c1 <> 'MF-2028-000001' OR v_c2 <> 'MF-2028-000002' OR v_c_next <> 'MF-2029-000001' THEN
    RAISE EXCEPTION 'FAIL [ID-1]: Unexpected codes %, %, %', v_c1, v_c2, v_c_next;
  END IF;
  RAISE NOTICE 'PASS [ID-1]: Annual patient ID counter and reset verified.';

  -- Act as Patient 1
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat1_uid::text, 'role', 'authenticated')::text, true);

  -- Book Doc 1 at 10:00–10:30 (blocks Doc 1 until 10:40 with 10m buffer)
  v_a1 := public.book_appointment(v_doc1_id, v_slot_1000, 30, v_pat1_id, 'Initial visit', 'idem-1');
  IF v_a1.status <> 'confirmed' OR upper(v_a1.blocked_range) <> (v_slot_1000 + interval '40 minutes') THEN
    RAISE EXCEPTION 'FAIL [BUF-1]: Expected confirmed + blocked_range ending at +40m!';
  END IF;

  -- 2. Cross-doctor patient overlap: Patient 1 tries Doc 2 at 10:00–10:30 (MUST FAIL)
  v_err := false;
  BEGIN
    PERFORM public.book_appointment(v_doc2_id, v_slot_1000, 30, v_pat1_id, 'Overlap', 'idem-pat-overlap');
  EXCEPTION WHEN exclusion_violation THEN
    v_err := true;
  END;
  IF NOT v_err THEN
    RAISE EXCEPTION 'FAIL [PAT-OVERLAP]: Patient 1 booked overlapping appointment across doctors!';
  END IF;
  RAISE NOTICE 'PASS [PAT-OVERLAP]: Cross-doctor patient overlap blocked.';

  -- Patient 1 books Doc 3 at 10:30–11:00 (after actual visit end; Doc 1 buffer must NOT block Doc 3!)
  PERFORM public.book_appointment(v_doc3_id, v_slot_1030, 30, v_pat1_id, 'Back-to-back diff doc', 'idem-diff-doc-after');
  RAISE NOTICE 'PASS [DOC-INDEP-1]: Doctor 1 buffer did NOT block Patient 1 booking Doctor 3 at 10:30.';

  -- Act as Patient 2
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat2_uid::text, 'role', 'authenticated')::text, true);

  -- 3. Ten-minute buffer enforcement: Patient 2 tries Doc 1 at 10:30 (within Doc 1's 10:30–10:40 buffer!)
  v_err := false;
  BEGIN
    PERFORM public.book_appointment(v_doc1_id, v_slot_1030, 30, v_pat2_id, 'Buffer collision', 'idem-buf-hit');
  EXCEPTION WHEN exclusion_violation THEN
    v_err := true;
  END;
  IF NOT v_err THEN
    RAISE EXCEPTION 'FAIL [BUF-2]: Buffer overlap on Doctor 1 was NOT rejected!';
  END IF;
  RAISE NOTICE 'PASS [BUF-2]: Doctor 1 ten-minute buffer blocked 10:30 booking.';

  -- 4. Different doctors simultaneous: Patient 2 books Doc 2 at 10:00–10:30 (MUST SUCCEED)
  PERFORM public.book_appointment(v_doc2_id, v_slot_1000, 30, v_pat2_id, 'Simultaneous', 'idem-sim-doc2');
  RAISE NOTICE 'PASS [SIMUL]: Different doctors accepted simultaneous 10:00 appointments.';

  -- Patient 2 books Doc 1 at 10:45–11:15 (after 10:40 buffer — MUST SUCCEED)
  PERFORM public.book_appointment(v_doc1_id, v_slot_1045, 30, v_pat2_id, 'Post-buffer', 'idem-post-buf');
  RAISE NOTICE 'PASS [BUF-3]: Post-buffer slot 10:45 succeeded.';

  -- 5. Chain-wide max 2 patient-initiated reschedules (A -> B -> C ok, C -> D blocked)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat1_uid::text, 'role', 'authenticated')::text, true);
  v_a2 := public.reschedule_appointment(v_a1.id, v_slot_1300, 30, NULL, 'First move', 'rs-1');
  v_a3 := public.reschedule_appointment(v_a2.id, v_slot_1400, 30, NULL, 'Second move', 'rs-2');

  IF (SELECT status FROM public.appointments WHERE id = v_a1.id) <> 'rescheduled'
     OR (SELECT status FROM public.appointments WHERE id = v_a2.id) <> 'rescheduled'
     OR v_a3.patient_reschedule_count <> 2 THEN
    RAISE EXCEPTION 'FAIL [RS-CHAIN-1]: Expected chain state rescheduled->rescheduled->confirmed(count=2)!';
  END IF;

  v_err := false;
  BEGIN
    PERFORM public.reschedule_appointment(v_a3.id, v_slot_1500, 30, NULL, 'Third move', 'rs-3');
  EXCEPTION WHEN raise_exception THEN
    v_err := (SQLERRM LIKE '%RESCHEDULE_LIMIT_REACHED%');
  END;
  IF NOT v_err THEN
    RAISE EXCEPTION 'FAIL [RS-CHAIN-2]: Third patient reschedule across chain was NOT blocked!';
  END IF;
  RAISE NOTICE 'PASS [RS-CHAIN]: Chain-wide max 2 patient-initiated reschedules enforced.';

  -- 6. Cancelled appointment suppresses pending 24h reminder + emails BOTH patient & doctor
  PERFORM public.cancel_appointment(v_a3.id, 'Patient cannot attend');
  -- Switch to admin role to verify notifications table (patients cannot read notifications via RLS)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid::text, 'role', 'authenticated')::text, true);
  SELECT status INTO v_rem_stat
  FROM public.notifications
  WHERE appointment_id = v_a3.id AND template_key = 'appointment_reminder_24h';
  IF v_rem_stat IS DISTINCT FROM 'cancelled' THEN
    RAISE EXCEPTION 'FAIL [CANCEL-REM]: Pending 24h reminder was not cancelled (status=%)!', v_rem_stat;
  END IF;

  SELECT count(*) INTO v_cancel_em
  FROM public.notifications
  WHERE appointment_id = v_a3.id AND template_key = 'appointment_cancelled';
  IF v_cancel_em <> 2 THEN
    RAISE EXCEPTION 'FAIL [CANCEL-BOTH]: Expected 2 cancellation emails (patient+doctor), got %!', v_cancel_em;
  END IF;
  RAISE NOTICE 'PASS [CANCEL]: Pending reminder suppressed; both patient & doctor notified.';

  -- 7. Conflicting doctor schedule change blocked (Doc 1 still has Patient 2 at 10:45–11:15)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_doc1_uid::text, 'role', 'authenticated')::text, true);
  v_err := false;
  BEGIN
    PERFORM public.update_doctor_schedule(v_sched1_id, '12:00'::time, '17:00'::time, true);
  EXCEPTION WHEN raise_exception THEN
    v_err := (SQLERRM LIKE '%SCHEDULE_CONFLICT%');
  END;
  IF NOT v_err THEN
    RAISE EXCEPTION 'FAIL [SCHED-CONFLICT]: Conflicting schedule shrink was NOT blocked!';
  END IF;
  RAISE NOTICE 'PASS [SCHED-CONFLICT]: Doctor schedule edit conflicting with confirmed booking blocked.';

  -- 8. Deactivated doctor creates resolution_task & blocks new bookings
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid::text, 'role', 'authenticated')::text, true);
  PERFORM public.deactivate_doctor(v_doc1_id, 'Extended medical leave');

  IF (SELECT count(*) FROM public.resolution_tasks WHERE trigger_type = 'doctor_deactivated') < 1 THEN
    RAISE EXCEPTION 'FAIL [DEACT-1]: Expected resolution_tasks entry for impacted appointment!';
  END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat1_uid::text, 'role', 'authenticated')::text, true);
  v_err := false;
  BEGIN
    PERFORM public.book_appointment(v_doc1_id, v_slot_1130, 30, v_pat1_id, 'Should fail', 'idem-deact');
  EXCEPTION WHEN raise_exception THEN
    v_err := (SQLERRM LIKE '%DOCTOR_UNAVAILABLE%');
  END;
  IF NOT v_err THEN
    RAISE EXCEPTION 'FAIL [DEACT-2]: Deactivated doctor accepted a new booking!';
  END IF;
  RAISE NOTICE 'PASS [DEACTIVATE]: Deactivated doctor blocked new bookings and created resolution_tasks.';

  RESET ROLE;
  RAISE NOTICE 'ALL BUSINESS CONSTRAINT TESTS PASSED.';
END;
$$;

ROLLBACK;
