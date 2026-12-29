-- MediFlow Phase 3 Milestone 2 — RLS, Column-Level Security, Immutability & Storage Security Tests
-- Runs inside a rolled-back transaction against a clean local Supabase PostgreSQL instance.
-- Uses synthetic test data only.
--
-- Usage:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_and_storage_test.sql

BEGIN;

-- Create synthetic auth.users + domain fixtures (as postgres/superuser)
DO $$
DECLARE
  v_admin_uid uuid := '10000000-0000-0000-0000-000000000001';
  v_hd_uid    uuid := '10000000-0000-0000-0000-000000000002';
  v_doc1_uid  uuid := '10000000-0000-0000-0000-000000000003';
  v_doc2_uid  uuid := '10000000-0000-0000-0000-000000000004';
  v_pat1_uid  uuid := '10000000-0000-0000-0000-000000000005';
  v_pat2_uid  uuid := '10000000-0000-0000-0000-000000000006';
  v_dept_id   uuid;
  v_doc1_id   uuid;
  v_doc2_id   uuid;
  v_pat1_id   uuid;
  v_pat2_id   uuid;
  v_doc1_file uuid;
  v_doc2_file uuid;
  v_appt1_id  uuid;
  v_count     integer;
  v_err       boolean;
  v_slot      timestamptz;
BEGIN
  SELECT id INTO v_dept_id FROM public.departments WHERE slug = 'general-medicine' LIMIT 1;

  -- Insert synthetic auth users (triggers private.handle_new_auth_user forcing role = 'patient')
  INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
  VALUES
    (v_admin_uid, 'admin.test@mediflow.invalid', now(), '{"full_name":"Admin Test","role":"admin"}'),
    (v_hd_uid,    'helpdesk.test@mediflow.invalid', now(), '{"full_name":"HelpDesk Test","role":"receptionist"}'),
    (v_doc1_uid,  'doc1.test@mediflow.invalid', now(), '{"full_name":"Dr One Test","role":"doctor"}'),
    (v_doc2_uid,  'doc2.test@mediflow.invalid', now(), '{"full_name":"Dr Two Test","role":"doctor"}'),
    (v_pat1_uid,  'pat1.test@mediflow.invalid', now(), '{"full_name":"Patient One","role":"admin"}'),
    (v_pat2_uid,  'pat2.test@mediflow.invalid', now(), '{"full_name":"Patient Two"}');

  -- VERIFY: signup trigger IGNORED raw_user_meta_data->>'role' (forced 'patient')
  IF (SELECT role FROM public.profiles WHERE id = v_pat1_uid) <> 'patient' THEN
    RAISE EXCEPTION 'FAIL: Signup trigger honored user_metadata role spoofing!';
  END IF;
  IF (SELECT role FROM public.profiles WHERE id = v_admin_uid) <> 'patient' THEN
    RAISE EXCEPTION 'FAIL: Signup trigger must always force role = patient on signup!';
  END IF;
  RAISE NOTICE 'PASS [AUTH-1]: Signup trigger ignores raw_user_meta_data role spoofing.';

  -- Promote staff accounts as privileged operator
  UPDATE public.profiles SET role = 'admin' WHERE id = v_admin_uid;
  UPDATE public.profiles SET role = 'receptionist' WHERE id = v_hd_uid;
  UPDATE public.profiles SET role = 'doctor' WHERE id = v_doc1_uid;
  UPDATE public.profiles SET role = 'doctor' WHERE id = v_doc2_uid;

  INSERT INTO public.doctors (id, profile_id, department_id, specialty, qualifications, license_number, offered_durations_minutes, buffer_minutes)
  VALUES
    ('20000000-0000-0000-0000-000000000001', v_doc1_uid, v_dept_id, 'General Medicine', 'MBBS, MD', 'LIC-TEST-0001', ARRAY[15,30,60], 10),
    ('20000000-0000-0000-0000-000000000002', v_doc2_uid, v_dept_id, 'General Medicine', 'MBBS, MD', 'LIC-TEST-0002', ARRAY[15,30,60], 10);
  v_doc1_id := '20000000-0000-0000-0000-000000000001';
  v_doc2_id := '20000000-0000-0000-0000-000000000002';

  INSERT INTO public.patients (id, full_legal_name, date_of_birth, email, mobile_number, is_email_notifications_enabled)
  VALUES
    ('30000000-0000-0000-0000-000000000001', 'Synthetic Patient One', '1990-01-01', 'pat1.test@mediflow.invalid', '9000000001', true),
    ('30000000-0000-0000-0000-000000000002', 'Synthetic Patient Two', '1992-02-02', 'pat2.test@mediflow.invalid', '9000000002', true);
  v_pat1_id := '30000000-0000-0000-0000-000000000001';
  v_pat2_id := '30000000-0000-0000-0000-000000000002';

  INSERT INTO public.patient_account_access (profile_id, patient_id, relationship, authorization_type, is_primary, can_book, can_view_records, can_manage_documents)
  VALUES
    (v_pat1_uid, v_pat1_id, 'self', 'self', true, true, true, true),
    (v_pat2_uid, v_pat2_id, 'self', 'self', true, true, true, true);

  -- Pick a guaranteed Monday–Saturday future slot at 10:00 IST
  v_slot := (
    (CASE WHEN EXTRACT(DOW FROM ((now() AT TIME ZONE 'Asia/Kolkata')::date + 2)) = 0
          THEN ((now() AT TIME ZONE 'Asia/Kolkata')::date + 3)
          ELSE ((now() AT TIME ZONE 'Asia/Kolkata')::date + 2)
     END)::text || ' 10:00:00'
  )::timestamp AT TIME ZONE 'Asia/Kolkata';

  -- Create appointment linking ONLY Doctor 1 <-> Patient 1
  INSERT INTO public.appointments (id, patient_id, doctor_id, department_id, slot_start, slot_end, duration_minutes, buffer_minutes_snapshot, blocked_range, status, booking_source, booked_by)
  VALUES (
    '40000000-0000-0000-0000-000000000001',
    v_pat1_id, v_doc1_id, v_dept_id,
    v_slot, v_slot + interval '30 minutes', 30, 10,
    tstzrange(v_slot, v_slot + interval '40 minutes', '[)'),
    'confirmed', 'patient_portal', v_pat1_uid
  );
  v_appt1_id := '40000000-0000-0000-0000-000000000001';

  INSERT INTO public.documents (id, patient_id, appointment_id, uploaded_by, uploaded_by_role, document_source, category, title, original_filename, storage_path, mime_type, file_size_bytes, upload_status)
  VALUES
    ('50000000-0000-0000-0000-000000000001', v_pat1_id, v_appt1_id, v_pat1_uid, 'patient', 'patient_history', 'lab_report', 'Lab 1', 'lab1.pdf', 'patients/' || v_pat1_id || '/50000000-0000-0000-0000-000000000001/lab1.pdf', 'application/pdf', 1024, 'verified'),
    ('50000000-0000-0000-0000-000000000002', v_pat2_id, NULL,       v_pat2_uid, 'patient', 'patient_history', 'lab_report', 'Lab 2', 'lab2.pdf', 'patients/' || v_pat2_id || '/50000000-0000-0000-0000-000000000002/lab2.pdf', 'application/pdf', 2048, 'verified');
  v_doc1_file := '50000000-0000-0000-0000-000000000001';
  v_doc2_file := '50000000-0000-0000-0000-000000000002';

  INSERT INTO public.appointment_events (appointment_id, event_type, to_status, actor_id, actor_role)
  VALUES (v_appt1_id, 'confirmed', 'confirmed', v_pat1_uid, 'patient');

  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, patient_id, summary)
  VALUES (v_admin_uid, 'admin', 'test.seed', 'appointment', v_appt1_id, v_pat1_id, 'Seeded audit log');

  -- 1. Check ANON restrictions
  SET LOCAL ROLE anon;
  SELECT count(*) INTO v_count FROM public.public_doctors_view;
  IF v_count < 2 THEN
    RAISE EXCEPTION 'FAIL [ANON-1]: anon should see active public doctors, saw %', v_count;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'public_doctors_view' AND column_name = 'license_number'
  ) THEN
    RAISE EXCEPTION 'FAIL [ANON-2]: public_doctors_view exposes license_number!';
  END IF;

  v_err := false;
  BEGIN
    PERFORM 1 FROM public.patients;
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := true;
  END;
  IF NOT v_err THEN
    RAISE EXCEPTION 'FAIL [ANON-3]: anon must NOT have SELECT privilege on public.patients!';
  END IF;

  v_err := false;
  BEGIN
    PERFORM 1 FROM public.doctors;
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := true;
  END;
  IF NOT v_err THEN
    RAISE EXCEPTION 'FAIL [ANON-4]: anon must NOT have SELECT privilege on raw public.doctors!';
  END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS [ANON]: Public view accessible (no license_number); raw PHI tables denied.';

  -- 2. Check PATIENT 1 data isolation & column-level privilege blocks
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat1_uid::text, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_count FROM public.patients;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [PAT-1]: Patient 1 saw % patient rows (expected 1)!', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.documents;
  IF v_count <> 1 OR (SELECT id FROM public.documents LIMIT 1) <> v_doc1_file THEN
    RAISE EXCEPTION 'FAIL [PAT-2]: Patient 1 saw unauthorized documents!';
  END IF;

  SELECT count(*) INTO v_count FROM public.audit_logs;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL [PAT-3]: Patient 1 must NOT see audit_logs!';
  END IF;

  -- Column escalation attempt: role -> 'admin'
  v_err := false;
  BEGIN
    UPDATE public.profiles SET role = 'admin' WHERE id = v_pat1_uid;
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := true;
  END;
  IF NOT v_err THEN
    RAISE EXCEPTION 'FAIL [PAT-4]: Patient 1 self-promoted role to admin!';
  END IF;

  -- Column escalation attempt: full_legal_name change
  v_err := false;
  BEGIN
    UPDATE public.patients SET full_legal_name = 'Tampered Name' WHERE id = v_pat1_id;
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := true;
  END;
  IF NOT v_err THEN
    RAISE EXCEPTION 'FAIL [PAT-5]: Patient 1 altered identity field full_legal_name!';
  END IF;

  -- Direct INSERT into appointments must fail
  v_err := false;
  BEGIN
    INSERT INTO public.appointments (patient_id, doctor_id, department_id, slot_start, slot_end, duration_minutes, buffer_minutes_snapshot, blocked_range, booking_source, booked_by)
    VALUES (v_pat1_id, v_doc1_id, v_dept_id, v_slot + interval '3 hours', v_slot + interval '3 hours 30 minutes', 30, 10, tstzrange(v_slot + interval '3 hours', v_slot + interval '3 hours 40 minutes', '[)'), 'patient_portal', v_pat1_uid);
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := true;
  END;
  IF NOT v_err THEN
    RAISE EXCEPTION 'FAIL [PAT-6]: Patient 1 inserted directly into public.appointments!';
  END IF;

  RESET ROLE;
  RAISE NOTICE 'PASS [PATIENT]: Isolation, column grants, and direct-write blocks verified.';

  -- 3. Check DOCTOR 1 vs DOCTOR 2 isolation & credential column lock
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_doc1_uid::text, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_count FROM public.patients;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [DOC-1]: Doctor 1 saw % patient rows (expected 1)!', v_count;
  END IF;

  v_err := false;
  BEGIN
    UPDATE public.doctors SET license_number = 'FAKE-999' WHERE id = v_doc1_id;
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := true;
  END;
  IF NOT v_err THEN
    RAISE EXCEPTION 'FAIL [DOC-2]: Doctor 1 altered own license_number!';
  END IF;
  RESET ROLE;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_doc2_uid::text, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO v_count FROM public.patients;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL [DOC-3]: Doctor 2 saw % patient rows without relationship (expected 0)!', v_count;
  END IF;
  SELECT count(*) INTO v_count FROM public.documents;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL [DOC-4]: Doctor 2 saw % document rows without relationship (expected 0)!', v_count;
  END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS [DOCTOR]: Active-care scoping and credential column locks verified.';

  -- 4. Check HELP DESK permissions (C-02: document metadata allowed, audit_logs denied, notifications denied)
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hd_uid::text, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_count FROM public.documents;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'FAIL [HD-1]: Help Desk should see 2 documents metadata (C-02), saw %', v_count;
  END IF;
  SELECT count(*) INTO v_count FROM public.audit_logs;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL [HD-2]: Help Desk must NOT read audit_logs!';
  END IF;
  SELECT count(*) INTO v_count FROM public.notifications;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL [HD-3]: Help Desk must NOT read notifications table!';
  END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS [HELPDESK]: Document visibility matches C-02; audit/notifications restricted.';

  -- 5. Check ADMIN permissions & append-only immutability
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid::text, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO v_count FROM public.audit_logs;
  IF v_count < 1 THEN
    RAISE EXCEPTION 'FAIL [ADM-1]: Admin should read audit_logs!';
  END IF;
  RESET ROLE;

  -- Superuser/table-owner immutability trigger check on audit_logs & appointment_events
  v_err := false;
  BEGIN
    UPDATE public.audit_logs SET summary = 'tampered';
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := true;
  END;
  IF NOT v_err THEN
    RAISE EXCEPTION 'FAIL [IMM-1]: audit_logs UPDATE was not blocked by trigger!';
  END IF;

  v_err := false;
  BEGIN
    DELETE FROM public.appointment_events;
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := true;
  END;
  IF NOT v_err THEN
    RAISE EXCEPTION 'FAIL [IMM-2]: appointment_events DELETE was not blocked by trigger!';
  END IF;
  RAISE NOTICE 'PASS [ADMIN & IMMUTABILITY]: Admin read-only audit access & append-only triggers verified.';

  -- 6. Check PRIVATE STORAGE bucket & zero direct storage.objects policies for anon/authenticated
  IF (SELECT public FROM storage.buckets WHERE id = 'patient-documents') IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'FAIL [STG-1]: patient-documents bucket MUST be private (public = false)!';
  END IF;

  SELECT count(*) INTO v_count
  FROM pg_policies
  WHERE schemaname = 'storage'
    AND tablename = 'objects'
    AND (qual ILIKE '%patient-documents%' OR with_check ILIKE '%patient-documents%');
  IF v_count > 0 THEN
    RAISE EXCEPTION 'FAIL [STG-2]: Found % direct storage.objects policy referencing patient-documents (expected 0 — default-deny)!', v_count;
  END IF;

  -- Attempt direct authenticated SELECT on storage.objects
  INSERT INTO storage.objects (bucket_id, name)
  VALUES ('patient-documents', 'patients/' || v_pat2_id || '/' || v_doc2_file || '/lab2.pdf');

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat1_uid::text, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO v_count FROM storage.objects WHERE bucket_id = 'patient-documents';
  IF v_count > 0 THEN
    RAISE EXCEPTION 'FAIL [STG-3]: Patient 1 directly accessed % object(s) in patient-documents!', v_count;
  END IF;
  RESET ROLE;

  RAISE NOTICE 'PASS [STORAGE]: Bucket private, zero direct storage.objects policies, direct access blocked.';
  RAISE NOTICE 'ALL RLS, COLUMN, IMMUTABILITY & STORAGE SECURITY TESTS PASSED.';
END;
$$;

ROLLBACK;
