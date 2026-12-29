-- MediFlow Phase 5 Milestone 1 — Patient Profile, Identity Requests, Dependent Isolation & Email Sync Tests
-- Runs inside a rolled-back transaction against local Supabase PostgreSQL.
-- Synthetic test data only.

BEGIN;

DO $$
DECLARE
  v_admin_uid uuid := '60000000-0000-0000-0000-000000000001';
  v_pat1_uid  uuid := '60000000-0000-0000-0000-000000000002';
  v_pat2_uid  uuid := '60000000-0000-0000-0000-000000000003';
  v_doc1_uid  uuid := '60000000-0000-0000-0000-000000000004';
  v_dept_id   uuid;
  v_doc1_id   uuid := '70000000-0000-0000-0000-000000000001';
  v_pat1_id   uuid;
  v_pat2_id   uuid;
  v_dep_id    uuid := '80000000-0000-0000-0000-000000000009';
  v_appt_id   uuid := '81000000-0000-0000-0000-000000000001';
  v_file_id   uuid := '82000000-0000-0000-0000-000000000001';
  v_code1     text;
  v_prof_json jsonb;
  v_req       public.patient_identity_change_requests%ROWTYPE;
  v_count     integer;
  v_err       boolean;
  v_slot      timestamptz;
BEGIN
  SELECT id INTO v_dept_id FROM public.departments WHERE slug = 'general-medicine' LIMIT 1;

  -- Create synthetic users via auth.users (triggers handle_new_auth_user)
  INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
  VALUES
    (v_admin_uid, 'p5.admin@mediflow.invalid', now(), '{"full_name":"P5 Admin"}'),
    (v_doc1_uid,  'p5.doc@mediflow.invalid',   now(), '{"full_name":"P5 Doctor"}'),
    (v_pat1_uid,  'p5.pat1@mediflow.invalid',  now(), '{"full_name":"Patient Alpha","date_of_birth":"1991-03-10","phone":"+91 98000 11111"}'),
    (v_pat2_uid,  'p5.pat2@mediflow.invalid',  now(), '{"full_name":"Patient Beta","date_of_birth":"1993-07-22","phone":"+91 98000 22222"}');

  UPDATE public.profiles SET role = 'admin' WHERE id = v_admin_uid;
  UPDATE public.profiles SET role = 'doctor' WHERE id = v_doc1_uid;

  INSERT INTO public.doctors (id, profile_id, department_id, specialty, qualifications, license_number, offered_durations_minutes, buffer_minutes)
  VALUES (v_doc1_id, v_doc1_uid, v_dept_id, 'General Medicine', 'MBBS, MD', 'P5-LIC-001', ARRAY[30], 10);

  SELECT patient_id INTO v_pat1_id
  FROM public.patient_account_access
  WHERE profile_id = v_pat1_uid AND relationship = 'self' AND status = 'active';
  SELECT patient_code INTO v_code1 FROM public.patients WHERE id = v_pat1_id;

  SELECT patient_id INTO v_pat2_id
  FROM public.patient_account_access
  WHERE profile_id = v_pat2_uid AND relationship = 'self' AND status = 'active';

  -- Link a dependent record to Patient 1 (must NEVER leak into self-profile RPCs)
  INSERT INTO public.patients (id, full_legal_name, date_of_birth, mobile_number)
  VALUES (v_dep_id, 'Minor Dependent', '2020-05-05', '+91 98000 11111');
  INSERT INTO public.patient_account_access (profile_id, patient_id, relationship, authorization_type, is_primary, can_book, can_view_records, can_manage_documents)
  VALUES (v_pat1_uid, v_dep_id, 'child', 'guardian_minor', false, true, true, true);

  -- Attach synthetic appointment & document to Patient 1 to verify integrity after updates
  v_slot := (
    (CASE WHEN EXTRACT(DOW FROM ((now() AT TIME ZONE 'Asia/Kolkata')::date + 2)) = 0
          THEN ((now() AT TIME ZONE 'Asia/Kolkata')::date + 3)
          ELSE ((now() AT TIME ZONE 'Asia/Kolkata')::date + 2)
     END)::text || ' 11:00:00'
  )::timestamp AT TIME ZONE 'Asia/Kolkata';

  INSERT INTO public.appointments (id, patient_id, doctor_id, department_id, slot_start, slot_end, duration_minutes, buffer_minutes_snapshot, blocked_range, status, booking_source, booked_by)
  VALUES (v_appt_id, v_pat1_id, v_doc1_id, v_dept_id, v_slot, v_slot + interval '30 minutes', 30, 10, tstzrange(v_slot, v_slot + interval '40 minutes', '[)'), 'confirmed', 'patient_portal', v_pat1_uid);

  INSERT INTO public.documents (id, patient_id, appointment_id, uploaded_by, uploaded_by_role, document_source, category, title, original_filename, storage_path, mime_type, file_size_bytes, upload_status)
  VALUES (v_file_id, v_pat1_id, v_appt_id, v_pat1_uid, 'patient', 'patient_history', 'lab_report', 'P5 Lab', 'p5.pdf', 'patients/' || v_pat1_id || '/' || v_file_id || '/p5.pdf', 'application/pdf', 512, 'verified');

  -- 1. Patient 1 views own self profile (and NEVER dependent record)
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat1_uid::text, 'role', 'authenticated')::text, true);

  v_prof_json := public.get_my_patient_profile();
  IF (v_prof_json ->> 'id')::uuid <> v_pat1_id OR (v_prof_json ->> 'patient_code') <> v_code1 THEN
    RAISE EXCEPTION 'FAIL [P5-1]: get_my_patient_profile returned wrong record!';
  END IF;
  RAISE NOTICE 'PASS [P5-1]: Self profile returned strictly (dependent excluded).';

  -- 2. Patient 1 updates mobile, address, emergency contact -> Patient ID unchanged
  v_prof_json := public.update_my_patient_profile(
    '+91 99999 88888',
    'Female',
    'O+',
    '42 Residency Road',
    'Apt 5B',
    'Bengaluru',
    'Karnataka',
    '560025',
    'Emergency Kin',
    '+91 99999 77777'
  );
  IF (v_prof_json ->> 'mobile_number') <> '+91 99999 88888'
     OR (v_prof_json ->> 'address_line1') <> '42 Residency Road'
     OR (v_prof_json ->> 'patient_code') <> v_code1 THEN
    RAISE EXCEPTION 'FAIL [P5-2]: Contact update did not persist or altered patient_code!';
  END IF;
  IF (SELECT phone FROM public.profiles WHERE id = v_pat1_uid) <> '+91 99999 88888' THEN
    RAISE EXCEPTION 'FAIL [P5-2]: profiles.phone did not sync!';
  END IF;
  RAISE NOTICE 'PASS [P5-2]: Permitted contact/address update succeeded; patient_code unchanged.';

  -- 3. Blocked direct mutations (legal name, DOB, patient_code, email, is_active, profiles.role, profiles.full_name)
  v_err := false;
  BEGIN
    UPDATE public.patients SET full_legal_name = 'Evil Rename' WHERE id = v_pat1_id;
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [P5-3a]: Direct full_legal_name update allowed!'; END IF;

  v_err := false;
  BEGIN
    UPDATE public.patients SET date_of_birth = '1980-01-01' WHERE id = v_pat1_id;
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [P5-3b]: Direct date_of_birth update allowed!'; END IF;

  v_err := false;
  BEGIN
    UPDATE public.patients SET patient_code = 'MF-2099-999999' WHERE id = v_pat1_id;
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [P5-3c]: Direct patient_code update allowed!'; END IF;

  v_err := false;
  BEGIN
    UPDATE public.patients SET email = 'spoof@mediflow.invalid' WHERE id = v_pat1_id;
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [P5-3d]: Direct patient email update allowed!'; END IF;

  v_err := false;
  BEGIN
    UPDATE public.patients SET is_active = false WHERE id = v_pat1_id;
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [P5-3e]: Direct patient is_active update allowed!'; END IF;

  v_err := false;
  BEGIN
    UPDATE public.profiles SET role = 'admin' WHERE id = v_pat1_uid;
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [P5-3f]: Direct profiles.role update allowed!'; END IF;

  v_err := false;
  BEGIN
    UPDATE public.profiles SET full_name = 'Bypass Name' WHERE id = v_pat1_uid;
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [P5-3g]: Direct profiles.full_name update allowed for patient!'; END IF;
  RAISE NOTICE 'PASS [P5-3]: All protected identity, status, email, and role columns blocked.';

  -- 4. Legal identity change request workflow + duplicate & invalid checks
  v_req := public.submit_patient_identity_change_request(
    'full_legal_name',
    'Patient Alpha Corrected',
    'Spelling error on registration form',
    'Passport spelling matches correction'
  );
  IF v_req.status <> 'pending' OR v_req.current_value <> 'Patient Alpha' THEN
    RAISE EXCEPTION 'FAIL [P5-4a]: Request not stored as pending with server current_value!';
  END IF;
  IF (SELECT full_legal_name FROM public.patients WHERE id = v_pat1_id) <> 'Patient Alpha' THEN
    RAISE EXCEPTION 'FAIL [P5-4b]: Verified name mutated before approval!';
  END IF;

  -- Duplicate pending request rejected
  v_err := false;
  BEGIN
    PERFORM public.submit_patient_identity_change_request('full_legal_name', 'Another Name', 'Second attempt reason');
  EXCEPTION WHEN unique_violation THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [P5-4c]: Duplicate pending request allowed!'; END IF;

  -- No-op same value rejected
  v_err := false;
  BEGIN
    PERFORM public.submit_patient_identity_change_request('date_of_birth', '1991-03-10', 'Same date of birth test');
  EXCEPTION WHEN invalid_parameter_value THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [P5-4d]: No-op DOB request allowed!'; END IF;

  -- Future DOB rejected
  v_err := false;
  BEGIN
    PERFORM public.submit_patient_identity_change_request('date_of_birth', '2999-01-01', 'Future date of birth test');
  EXCEPTION WHEN invalid_parameter_value THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [P5-4e]: Future DOB request allowed!'; END IF;

  -- Direct self-approval / UPDATE blocked
  v_err := false;
  BEGIN
    UPDATE public.patient_identity_change_requests SET status = 'approved' WHERE id = v_req.id;
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [P5-4f]: Direct approval UPDATE allowed!'; END IF;

  -- Direct INSERT blocked
  v_err := false;
  BEGIN
    INSERT INTO public.patient_identity_change_requests (patient_id, requested_by, field_name, current_value, requested_value, reason)
    VALUES (v_pat1_id, v_pat1_uid, 'date_of_birth', '1991-03-10', '1991-03-11', 'Direct insert test');
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [P5-4g]: Direct INSERT into change requests allowed!'; END IF;
  RAISE NOTICE 'PASS [P5-4]: Identity change requests, duplicate/invalid guards, and self-approval blocks verified.';

  -- 5. Patient 2 isolation check
  RESET ROLE;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat2_uid::text, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_count FROM public.patients WHERE id = v_pat1_id;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [P5-5a]: Patient 2 saw Patient 1!'; END IF;
  SELECT count(*) INTO v_count FROM public.patient_identity_change_requests;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [P5-5b]: Patient 2 saw Patient 1 change request!'; END IF;
  IF (public.get_my_patient_profile() ->> 'id')::uuid <> v_pat2_id THEN
    RAISE EXCEPTION 'FAIL [P5-5c]: Patient 2 got wrong self profile!';
  END IF;
  RAISE NOTICE 'PASS [P5-5]: Cross-patient isolation verified on patients and identity requests.';

  -- 6. Verify Auth email change syncs profiles.email + patients.email + audit log
  RESET ROLE;
  UPDATE auth.users SET email = 'p5.pat1.new@mediflow.invalid' WHERE id = v_pat1_uid;

  IF (SELECT email FROM public.profiles WHERE id = v_pat1_uid) <> 'p5.pat1.new@mediflow.invalid' THEN
    RAISE EXCEPTION 'FAIL [P5-6a]: profiles.email did not sync!';
  END IF;
  IF (SELECT email FROM public.patients WHERE id = v_pat1_id) <> 'p5.pat1.new@mediflow.invalid' THEN
    RAISE EXCEPTION 'FAIL [P5-6b]: patients.email did not sync!';
  END IF;
  RAISE NOTICE 'PASS [P5-6]: Auth email change synced cleanly to profiles and self patient record.';

  -- 7. Verify audit log entries + intact appointment/document associations + no self-approval constraint
  SELECT count(*) INTO v_count FROM public.audit_logs WHERE patient_id = v_pat1_id AND action = 'patient.profile_updated';
  IF v_count < 1 THEN RAISE EXCEPTION 'FAIL [P5-7a]: Missing patient.profile_updated audit log!'; END IF;
  SELECT count(*) INTO v_count FROM public.audit_logs WHERE patient_id = v_pat1_id AND action = 'patient.identity_change_requested';
  IF v_count < 1 THEN RAISE EXCEPTION 'FAIL [P5-7b]: Missing patient.identity_change_requested audit log!'; END IF;
  SELECT count(*) INTO v_count FROM public.audit_logs WHERE patient_id = v_pat1_id AND action = 'patient.email_changed';
  IF v_count < 1 THEN RAISE EXCEPTION 'FAIL [P5-7c]: Missing patient.email_changed audit log!'; END IF;

  IF NOT EXISTS (SELECT 1 FROM public.appointments WHERE id = v_appt_id AND patient_id = v_pat1_id)
     OR NOT EXISTS (SELECT 1 FROM public.documents WHERE id = v_file_id AND patient_id = v_pat1_id) THEN
    RAISE EXCEPTION 'FAIL [P5-7d]: Existing appointment/document association disrupted!';
  END IF;

  v_err := false;
  BEGIN
    UPDATE public.patient_identity_change_requests
    SET status = 'approved', reviewed_by = v_pat1_uid, reviewed_at = now()
    WHERE id = v_req.id;
  EXCEPTION WHEN check_violation THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [P5-7e]: DB constraint allowed self-approval!'; END IF;

  RAISE NOTICE 'PASS [P5-7]: Audit logs, record integrity, and no-self-approval constraint verified.';
  RAISE NOTICE 'ALL PHASE 5 PATIENT PROFILE & IDENTITY REQUEST SECURITY TESTS PASSED.';
END;
$$;

ROLLBACK;
