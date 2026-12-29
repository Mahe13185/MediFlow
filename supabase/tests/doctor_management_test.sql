-- MediFlow Phase 6 Milestone 2 — Doctor Profile, Schedules, Leave & Authorization Tests
-- Runs inside a rolled-back transaction against local Supabase PostgreSQL.
-- Synthetic data only.

BEGIN;

DO $$
DECLARE
  v_dept_id   uuid;
  v_admin_uid uuid := 'b0000000-0000-0000-0000-000000000001';
  v_hd_uid    uuid := 'b0000000-0000-0000-0000-000000000002';
  v_doc1_uid  uuid := 'b0000000-0000-0000-0000-000000000003';
  v_doc2_uid  uuid := 'b0000000-0000-0000-0000-000000000004';
  v_pat_uid   uuid := 'b0000000-0000-0000-0000-000000000005';
  v_doc1_id   uuid := 'b1000000-0000-0000-0000-000000000001';
  v_doc2_id   uuid := 'b1000000-0000-0000-0000-000000000002';
  v_pat_id    uuid;
  v_sched1    uuid;
  v_req1      uuid;
  v_req2      uuid;
  v_slot_date date;
  v_dow       smallint;
  v_slot      timestamptz;
  v_appt_id   uuid;
  v_leave_res jsonb;
  v_err       boolean;
  v_count     integer;
BEGIN
  SELECT id INTO v_dept_id FROM public.departments WHERE slug = 'general-medicine' LIMIT 1;

  INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
  VALUES
    (v_admin_uid, 'm26.admin@mediflow.invalid', now(), '{"full_name":"M26 Admin"}'),
    (v_hd_uid,    'm26.hd@mediflow.invalid',    now(), '{"full_name":"M26 HelpDesk"}'),
    (v_doc1_uid,  'm26.doc1@mediflow.invalid',  now(), '{"full_name":"Dr. One M26"}'),
    (v_doc2_uid,  'm26.doc2@mediflow.invalid',  now(), '{"full_name":"Dr. Two M26"}'),
    (v_pat_uid,   'm26.pat@mediflow.invalid',   now(), '{"full_name":"Patient M26","date_of_birth":"1992-01-15","phone":"+91 98000 10001"}');

  UPDATE public.profiles SET role = 'admin' WHERE id = v_admin_uid;
  UPDATE public.profiles SET role = 'receptionist' WHERE id = v_hd_uid;
  UPDATE public.profiles SET role = 'doctor' WHERE id IN (v_doc1_uid, v_doc2_uid);

  INSERT INTO public.doctors (id, profile_id, department_id, specialty, qualifications, license_number, offered_durations_minutes, buffer_minutes)
  VALUES
    (v_doc1_id, v_doc1_uid, v_dept_id, 'General Medicine', 'MBBS', 'M26-LIC-001', ARRAY[15,30], 10),
    (v_doc2_id, v_doc2_uid, v_dept_id, 'General Medicine', 'MBBS, MD', 'M26-LIC-002', ARRAY[30], 10);

  SELECT patient_id INTO v_pat_id FROM public.patient_account_access
  WHERE profile_id = v_pat_uid AND relationship = 'self' AND status = 'active';

  -- Pick a future Monday–Saturday date (guaranteed open)
  v_slot_date := CASE
    WHEN EXTRACT(DOW FROM ((now() AT TIME ZONE 'Asia/Kolkata')::date + 2)) = 0
    THEN ((now() AT TIME ZONE 'Asia/Kolkata')::date + 3)
    ELSE ((now() AT TIME ZONE 'Asia/Kolkata')::date + 2)
  END;
  v_dow := EXTRACT(DOW FROM v_slot_date)::smallint;
  v_slot := (v_slot_date::text || ' 10:00:00')::timestamp AT TIME ZONE 'Asia/Kolkata';

  -- 1. Doctor 1 updates allowed profile fields; blocked from sensitive fields directly
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_doc1_uid::text, 'role', 'authenticated')::text, true);

  PERFORM public.update_my_doctor_profile('+91 98765 11111', 'Updated bio', 7, ARRAY[15, 30, 60]);
  IF (SELECT experience_years FROM public.doctors WHERE id = v_doc1_id) <> 7
     OR (SELECT phone FROM public.profiles WHERE id = v_doc1_uid) <> '+91 98765 11111' THEN
    RAISE EXCEPTION 'FAIL [D6M2-1a]: Allowed profile update did not persist!';
  END IF;

  v_err := false;
  BEGIN
    UPDATE public.doctors SET license_number = 'BYPASS' WHERE id = v_doc1_id;
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6M2-1b]: Direct license_number update allowed!'; END IF;

  v_err := false;
  BEGIN
    UPDATE public.doctors SET specialty = 'Bypass Spec' WHERE id = v_doc1_id;
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6M2-1c]: Direct specialty update allowed!'; END IF;

  -- Sensitive change request submitted; duplicate pending blocked; self-review blocked
  SELECT id INTO v_req1 FROM public.submit_doctor_profile_change_request('M26-LIC-NEW', 'MBBS, MD', 'Internal Medicine', 'Completed MD residency');

  v_err := false;
  BEGIN
    PERFORM public.submit_doctor_profile_change_request(NULL, 'MBBS, DNB', NULL, 'Duplicate test');
  EXCEPTION WHEN unique_violation THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6M2-1d]: Duplicate pending credential request allowed!'; END IF;

  v_err := false;
  BEGIN
    PERFORM public.review_doctor_profile_change_request(v_req1, 'approved', 'self approve');
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6M2-1e]: Doctor approved own credential request!'; END IF;
  RAISE NOTICE 'PASS [D6M2-1]: Doctor profile edits, sensitive locks, request & self-review blocks verified.';

  -- 2. Schedules: Sunday closed, outside hours, bad grid, split-day break allowed, overlap blocked
  v_err := false;
  BEGIN
    PERFORM public.create_doctor_schedule(0::smallint, '09:00', '13:00');
  EXCEPTION WHEN invalid_parameter_value THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6M2-2a]: Sunday schedule allowed!'; END IF;

  v_err := false;
  BEGIN
    PERFORM public.create_doctor_schedule(v_dow, '08:00', '12:00');
  EXCEPTION WHEN invalid_parameter_value THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6M2-2b]: Before-hours schedule allowed!'; END IF;

  v_err := false;
  BEGIN
    PERFORM public.create_doctor_schedule(v_dow, '09:10', '12:00');
  EXCEPTION WHEN invalid_parameter_value THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6M2-2c]: Non-grid-aligned schedule allowed!'; END IF;

  SELECT id INTO v_sched1 FROM public.create_doctor_schedule(v_dow, '09:00', '13:00');
  PERFORM public.create_doctor_schedule(v_dow, '14:00', '18:00'); -- 13:00-14:00 lunch break

  v_err := false;
  BEGIN
    PERFORM public.create_doctor_schedule(v_dow, '12:00', '15:00');
  EXCEPTION WHEN exclusion_violation THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6M2-2d]: Overlapping schedule allowed!'; END IF;
  RAISE NOTICE 'PASS [D6M2-2]: Hospital hours, Sunday closure, grid, break split & overlap guards verified.';

  -- 3. Doctor 2 cannot modify Doctor 1 schedules or view Doctor 1 leaves
  RESET ROLE;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_doc2_uid::text, 'role', 'authenticated')::text, true);

  v_err := false;
  BEGIN
    PERFORM public.update_doctor_schedule(v_sched1, '10:00', '12:00', true);
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6M2-3a]: Doctor 2 modified Doctor 1 schedule!'; END IF;

  v_err := false;
  BEGIN
    PERFORM * FROM public.list_doctor_schedules(v_doc1_id);
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6M2-3b]: Doctor 2 read Doctor 1 schedule!'; END IF;

  SELECT count(*) INTO v_count FROM public.list_doctor_profile_change_requests();
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [D6M2-3c]: Doctor 2 saw Doctor 1 credential request!'; END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS [D6M2-3]: Cross-doctor isolation verified.';

  -- 4. Patient books confirmed appointment -> schedule conflict blocked (C-05) -> leave preserves & opens task
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat_uid::text, 'role', 'authenticated')::text, true);

  -- Patient denied from doctor management RPCs
  v_err := false;
  BEGIN
    PERFORM public.create_doctor_schedule(v_dow, '09:00', '12:00', v_doc1_id);
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6M2-4a]: Patient created doctor schedule!'; END IF;

  SELECT id INTO v_appt_id FROM public.book_appointment(v_doc1_id, v_slot, 30, v_pat_id, 'Checkup');
  RESET ROLE;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_doc1_uid::text, 'role', 'authenticated')::text, true);

  v_err := false;
  BEGIN
    PERFORM public.update_doctor_schedule(v_sched1, '11:00', '13:00', true);
  EXCEPTION WHEN raise_exception THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6M2-4b]: Conflicting schedule change allowed over confirmed appointment!'; END IF;

  -- Doctor 1 submits partial-day leave covering 10:00 slot
  v_leave_res := public.create_doctor_leave(v_slot - interval '30 minutes', v_slot + interval '2 hours', 'leave', 'Urgent conference');
  IF (v_leave_res ->> 'impacted_appointments_count')::integer <> 1 THEN
    RAISE EXCEPTION 'FAIL [D6M2-4c]: Expected 1 impacted appointment, got %', v_leave_res;
  END IF;

  -- Overlapping leave blocked
  v_err := false;
  BEGIN
    PERFORM public.create_doctor_leave(v_slot, v_slot + interval '3 hours', 'leave', 'Overlap');
  EXCEPTION WHEN exclusion_violation THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6M2-4d]: Overlapping leave allowed!'; END IF;
  RESET ROLE;

  IF (SELECT status FROM public.appointments WHERE id = v_appt_id) <> 'confirmed'
     OR NOT (SELECT requires_reassignment FROM public.appointments WHERE id = v_appt_id) THEN
    RAISE EXCEPTION 'FAIL [D6M2-4e]: Confirmed appointment was not preserved and flagged!';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.resolution_tasks WHERE appointment_id = v_appt_id AND status = 'open' AND trigger_type = 'doctor_leave') THEN
    RAISE EXCEPTION 'FAIL [D6M2-4f]: Missing open resolution_task for doctor_leave!';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.notifications WHERE appointment_id = v_appt_id AND template_key = 'doctor_leave_patient_notice') THEN
    RAISE EXCEPTION 'FAIL [D6M2-4g]: Missing patient leave notification in outbox!';
  END IF;

  -- New booking inside leave window is blocked
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat_uid::text, 'role', 'authenticated')::text, true);
  v_err := false;
  BEGIN
    PERFORM public.book_appointment(v_doc1_id, v_slot + interval '1 hour', 30, v_pat_id, 'Should fail');
  EXCEPTION WHEN raise_exception THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6M2-4h]: Booking allowed during active leave!'; END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS [D6M2-4]: C-05 schedule protection, leave preservation, tasks, notification & booking block verified.';

  -- 5. Help Desk denied Admin actions; Admin approves credential request & duplicate review blocked
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hd_uid::text, 'role', 'authenticated')::text, true);
  v_err := false;
  BEGIN
    PERFORM public.review_doctor_profile_change_request(v_req1, 'approved', 'unauthorized');
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6M2-5a]: Help Desk approved doctor credential change!'; END IF;
  RESET ROLE;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid::text, 'role', 'authenticated')::text, true);
  PERFORM public.review_doctor_profile_change_request(v_req1, 'approved', 'Verified MD certificate.');

  v_err := false;
  BEGIN
    PERFORM public.review_doctor_profile_change_request(v_req1, 'rejected', 'Re-review');
  EXCEPTION WHEN invalid_parameter_value THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6M2-5b]: Re-review of credential request allowed!'; END IF;
  RESET ROLE;

  IF (SELECT license_number FROM public.doctors WHERE id = v_doc1_id) <> 'M26-LIC-NEW'
     OR (SELECT specialty FROM public.doctors WHERE id = v_doc1_id) <> 'Internal Medicine' THEN
    RAISE EXCEPTION 'FAIL [D6M2-5c]: Approved credential change did not apply!';
  END IF;

  -- Check rejection requires meaningful comment
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_doc1_uid::text, 'role', 'authenticated')::text, true);
  SELECT id INTO v_req2 FROM public.submit_doctor_profile_change_request(NULL, NULL, 'Cardiology', 'Second change test');
  RESET ROLE;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid::text, 'role', 'authenticated')::text, true);
  v_err := false;
  BEGIN
    PERFORM public.review_doctor_profile_change_request(v_req2, 'rejected', 'no');
  EXCEPTION WHEN invalid_parameter_value THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6M2-5d]: Short rejection comment allowed!'; END IF;
  PERFORM public.review_doctor_profile_change_request(v_req2, 'rejected', 'Specialty certification missing.');
  RESET ROLE;

  IF (SELECT specialty FROM public.doctors WHERE id = v_doc1_id) <> 'Internal Medicine' THEN
    RAISE EXCEPTION 'FAIL [D6M2-5e]: Rejected change mutated specialty!';
  END IF;

  RAISE NOTICE 'PASS [D6M2-5]: Help Desk denied, Admin approve/reject & duplicate review blocks verified.';
  RAISE NOTICE 'ALL PHASE 6 MILESTONE 2 DOCTOR MANAGEMENT SECURITY TESTS PASSED.';
END;
$$;

ROLLBACK;
