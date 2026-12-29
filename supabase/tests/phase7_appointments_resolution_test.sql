-- MediFlow Phase 7 — Appointment Management, Status Lifecycle & Resolution Workflow Tests
-- Runs inside a rolled-back transaction against local Supabase PostgreSQL.
-- Synthetic data only.

BEGIN;

DO $$
DECLARE
  v_dept_id    uuid;
  v_admin_uid  uuid := 'e0000000-0000-0000-0000-000000000001';
  v_hd_uid     uuid := 'e0000000-0000-0000-0000-000000000002';
  v_doc1_uid   uuid := 'e0000000-0000-0000-0000-000000000003';
  v_doc2_uid   uuid := 'e0000000-0000-0000-0000-000000000004';
  v_pat1_uid   uuid := 'e0000000-0000-0000-0000-000000000005';
  v_pat2_uid   uuid := 'e0000000-0000-0000-0000-000000000006';
  v_doc1_id    uuid := 'e1000000-0000-0000-0000-000000000001';
  v_doc2_id    uuid := 'e1000000-0000-0000-0000-000000000002';
  v_pat1_id    uuid;
  v_pat2_id    uuid;
  v_day        date;
  v_dow        smallint;
  v_t10        timestamptz;
  v_t11        timestamptz;
  v_t12        timestamptz;
  v_appt1      uuid;
  v_appt2      uuid;
  v_appt_alt   uuid;
  v_task1      uuid;
  v_task2      uuid;
  v_resp       jsonb;
  v_count      integer;
  v_err        boolean;
BEGIN
  SELECT id INTO v_dept_id FROM public.departments WHERE slug = 'general-medicine' LIMIT 1;

  INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
  VALUES
    (v_admin_uid, 'p7.admin@mediflow.invalid', now(), '{"full_name":"P7 Admin"}'),
    (v_hd_uid,    'p7.hd@mediflow.invalid',    now(), '{"full_name":"P7 HelpDesk"}'),
    (v_doc1_uid,  'p7.doc1@mediflow.invalid',  now(), '{"full_name":"Dr. P7 One"}'),
    (v_doc2_uid,  'p7.doc2@mediflow.invalid',  now(), '{"full_name":"Dr. P7 Two"}'),
    (v_pat1_uid,  'p7.pat1@mediflow.invalid',  now(), '{"full_name":"P7 Patient One","date_of_birth":"1992-01-01","phone":"+91 98000 11111"}'),
    (v_pat2_uid,  'p7.pat2@mediflow.invalid',  now(), '{"full_name":"P7 Patient Two","date_of_birth":"1993-02-02","phone":"+91 98000 22222"}');

  UPDATE public.profiles SET role = 'admin' WHERE id = v_admin_uid;
  UPDATE public.profiles SET role = 'receptionist' WHERE id = v_hd_uid;
  UPDATE public.profiles SET role = 'doctor' WHERE id IN (v_doc1_uid, v_doc2_uid);

  INSERT INTO public.doctors (id, profile_id, department_id, specialty, qualifications, license_number, offered_durations_minutes, buffer_minutes)
  VALUES
    (v_doc1_id, v_doc1_uid, v_dept_id, 'General Medicine', 'MBBS', 'P7-LIC-1', ARRAY[30], 10),
    (v_doc2_id, v_doc2_uid, v_dept_id, 'General Medicine', 'MBBS, MD', 'P7-LIC-2', ARRAY[30], 10);

  SELECT patient_id INTO v_pat1_id FROM public.patient_account_access WHERE profile_id = v_pat1_uid AND relationship = 'self';
  SELECT patient_id INTO v_pat2_id FROM public.patient_account_access WHERE profile_id = v_pat2_uid AND relationship = 'self';

  v_day := CASE WHEN EXTRACT(DOW FROM ((now() AT TIME ZONE 'Asia/Kolkata')::date + 3)) = 0
                THEN ((now() AT TIME ZONE 'Asia/Kolkata')::date + 4)
                ELSE ((now() AT TIME ZONE 'Asia/Kolkata')::date + 3) END;
  v_dow := EXTRACT(DOW FROM v_day)::smallint;
  v_t10 := (v_day::text || ' 10:00:00')::timestamp AT TIME ZONE 'Asia/Kolkata';
  v_t11 := (v_day::text || ' 11:00:00')::timestamp AT TIME ZONE 'Asia/Kolkata';
  v_t12 := (v_day::text || ' 12:00:00')::timestamp AT TIME ZONE 'Asia/Kolkata';

  INSERT INTO public.doctor_schedules (doctor_id, day_of_week, start_time, end_time)
  VALUES
    (v_doc1_id, v_dow, '09:00', '18:00'),
    (v_doc2_id, v_dow, '09:00', '18:00');

  -- 1. Patient 1 books, views own list/details; Patient 2 cannot read Patient 1 appointment
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat1_uid::text, 'role', 'authenticated')::text, true);

  SELECT id INTO v_appt1 FROM public.book_appointment(v_doc1_id, v_t10, 30, v_pat1_id, 'Annual checkup');
  IF (SELECT count(*) FROM public.list_my_appointments()) <> 1 THEN
    RAISE EXCEPTION 'FAIL [P7-1a]: Patient 1 did not see booked appointment!';
  END IF;
  IF (public.get_appointment_details(v_appt1) -> 'appointment' ->> 'status') <> 'confirmed' THEN
    RAISE EXCEPTION 'FAIL [P7-1b]: Unexpected appointment status!';
  END IF;
  RESET ROLE;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat2_uid::text, 'role', 'authenticated')::text, true);
  v_err := false;
  BEGIN
    PERFORM public.get_appointment_details(v_appt1);
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [P7-1c]: Patient 2 accessed Patient 1 appointment details!'; END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS [P7-1]: Booking, self list/details & cross-patient isolation verified.';

  -- 2. Help Desk check-in -> Doctor start consultation -> Doctor completed (no auto transitions)
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hd_uid::text, 'role', 'authenticated')::text, true);
  PERFORM public.transition_appointment_status(v_appt1, 'checked_in', 'Arrived at reception');

  -- Help Desk cannot mark completed
  v_err := false;
  BEGIN
    PERFORM public.transition_appointment_status(v_appt1, 'completed', 'HD bypass');
  EXCEPTION WHEN raise_exception THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [P7-2a]: Help Desk marked appointment completed!'; END IF;
  RESET ROLE;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_doc1_uid::text, 'role', 'authenticated')::text, true);
  PERFORM public.transition_appointment_status(v_appt1, 'in_consultation');
  PERFORM public.transition_appointment_status(v_appt1, 'completed', 'Finished visit');
  RESET ROLE;

  -- Doctor 2 cannot view Doctor 1 appointment list
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_doc2_uid::text, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO v_count FROM public.list_doctor_appointments();
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [P7-2b]: Doctor 2 saw Doctor 1 appointments!'; END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS [P7-2]: Help Desk check-in, Doctor manual consult/complete & doctor isolation verified.';

  -- 3. Resolution workflow: Leave -> open task -> Admin suggests Doctor 2 -> proposes -> Patient DECLINES (preserved!) -> manual assist
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat1_uid::text, 'role', 'authenticated')::text, true);
  SELECT id INTO v_appt2 FROM public.book_appointment(v_doc1_id, v_t11, 30, v_pat1_id, 'Follow-up');
  RESET ROLE;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_doc1_uid::text, 'role', 'authenticated')::text, true);
  PERFORM public.create_doctor_leave(v_t11 - interval '30 minutes', v_t11 + interval '2 hours', 'leave', 'Sudden seminar');
  RESET ROLE;

  SELECT id INTO v_task1 FROM public.resolution_tasks WHERE appointment_id = v_appt2 AND status = 'open';
  IF v_task1 IS NULL THEN RAISE EXCEPTION 'FAIL [P7-3a]: Missing open resolution_task!'; END IF;

  -- Help Desk cannot send Admin-confirmed proposals
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hd_uid::text, 'role', 'authenticated')::text, true);
  v_err := false;
  BEGIN
    PERFORM public.propose_replacement_appointment(v_task1, v_doc2_id, v_t12, 30);
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [P7-3b]: Help Desk sent Admin proposal!'; END IF;
  RESET ROLE;

  -- Admin checks alternative doctors & proposes Doctor 2 at 12:00
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid::text, 'role', 'authenticated')::text, true);
  IF NOT EXISTS (SELECT 1 FROM public.get_alternative_doctors_for_task(v_task1) WHERE doctor_id = v_doc2_id) THEN
    RAISE EXCEPTION 'FAIL [P7-3c]: Alternative doctor suggestion missed Doctor 2!';
  END IF;
  PERFORM public.propose_replacement_appointment(v_task1, v_doc2_id, v_t12, 30);
  -- Duplicate proposal blocked
  v_err := false;
  BEGIN
    PERFORM public.propose_replacement_appointment(v_task1, v_doc2_id, v_t12, 30);
  EXCEPTION WHEN raise_exception THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [P7-3d]: Duplicate proposal allowed!'; END IF;
  RESET ROLE;

  -- Patient 2 cannot respond to Patient 1's proposal
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat2_uid::text, 'role', 'authenticated')::text, true);
  v_err := false;
  BEGIN
    PERFORM public.respond_to_replacement_proposal(v_task1, true, 'steal');
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [P7-3e]: Patient 2 responded to Patient 1 proposal!'; END IF;
  RESET ROLE;

  -- Patient 1 DECLINES -> original appointment preserved, task moves to rejected_needs_manual_assist
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat1_uid::text, 'role', 'authenticated')::text, true);
  v_resp := public.respond_to_replacement_proposal(v_task1, false, 'Prefer afternoon');
  RESET ROLE;
  IF (v_resp ->> 'status') <> 'rejected_needs_manual_assist'
     OR (SELECT status FROM public.appointments WHERE id = v_appt2) <> 'confirmed' THEN
    RAISE EXCEPTION 'FAIL [P7-3f]: Declined proposal altered original appointment!';
  END IF;
  RAISE NOTICE 'PASS [P7-3]: Proposal creation, duplicate block, isolation & decline preservation verified.';

  -- 4. Second proposal (after closing rejected task for manual retry) ACCEPTED -> creates replacement, links chain, notifies BOTH old & new doctors!
  UPDATE public.resolution_tasks SET status = 'resolved_rescheduled', resolved_at = now() WHERE id = v_task1;
  INSERT INTO public.resolution_tasks (appointment_id, trigger_type, status)
  VALUES (v_appt2, 'doctor_leave', 'open')
  RETURNING id INTO v_task2;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid::text, 'role', 'authenticated')::text, true);
  PERFORM public.propose_replacement_appointment(v_task2, v_doc2_id, v_t12, 30);
  RESET ROLE;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat1_uid::text, 'role', 'authenticated')::text, true);
  v_resp := public.respond_to_replacement_proposal(v_task2, true, 'Works for me');
  v_appt_alt := (v_resp ->> 'new_appointment_id')::uuid;
  RESET ROLE;

  IF (SELECT status FROM public.appointments WHERE id = v_appt2) <> 'rescheduled'
     OR (SELECT rescheduled_to_id FROM public.appointments WHERE id = v_appt2) <> v_appt_alt
     OR (SELECT rescheduled_from_id FROM public.appointments WHERE id = v_appt_alt) <> v_appt2
     OR (SELECT patient_reschedule_count FROM public.appointments WHERE id = v_appt_alt) <> 0 THEN
    RAISE EXCEPTION 'FAIL [P7-4a]: Acceptance did not preserve chain or wrongly consumed patient reschedule quota!';
  END IF;

  -- Both OLD doctor and NEW doctor notified!
  IF NOT EXISTS (SELECT 1 FROM public.notifications WHERE appointment_id = v_appt_alt AND recipient_email = 'p7.doc1@mediflow.invalid')
     OR NOT EXISTS (SELECT 1 FROM public.notifications WHERE appointment_id = v_appt_alt AND recipient_email = 'p7.doc2@mediflow.invalid') THEN
    RAISE EXCEPTION 'FAIL [P7-4b]: Reschedule across doctors failed to notify BOTH doctors!';
  END IF;
  -- Old appointment reminder cancelled
  IF EXISTS (SELECT 1 FROM public.notifications WHERE appointment_id = v_appt2 AND template_key LIKE '%reminder%' AND status = 'pending') THEN
    RAISE EXCEPTION 'FAIL [P7-4c]: Pending reminder survived reschedule!';
  END IF;

  RAISE NOTICE 'PASS [P7-4]: Explicit acceptance, chain linkage, zero quota charge & dual-doctor notifications verified.';
  RAISE NOTICE 'ALL PHASE 7 APPOINTMENT & RESOLUTION WORKFLOW TESTS PASSED.';
END;
$$;

ROLLBACK;
