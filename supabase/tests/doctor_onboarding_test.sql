-- MediFlow Phase 6 Milestone 1 — Doctor Application, Admin Review & Idempotent Provisioning Tests
-- Runs inside a rolled-back transaction against local Supabase PostgreSQL.
-- Synthetic data only.

BEGIN;

DO $$
DECLARE
  v_dept_id    uuid;
  v_admin_uid  uuid := 'a0000000-0000-0000-0000-000000000001';
  v_hd_uid     uuid := 'a0000000-0000-0000-0000-000000000002';
  v_doc_uid    uuid := 'a0000000-0000-0000-0000-000000000003';
  v_pat_uid    uuid := 'a0000000-0000-0000-0000-000000000004';
  v_prov_uid   uuid := 'a0000000-0000-0000-0000-000000000005';
  v_deact_adm  uuid := 'a0000000-0000-0000-0000-000000000006';
  v_existing_d uuid := 'a1000000-0000-0000-0000-000000000001';
  v_deact_d    uuid := 'a1000000-0000-0000-0000-000000000002';
  v_pat_id     uuid;
  v_res        jsonb;
  v_app1_id    uuid;
  v_app2_id    uuid;
  v_self_app   uuid;
  v_claim      jsonb;
  v_comp1      jsonb;
  v_comp2      jsonb;
  v_count      integer;
  v_err        boolean;
  v_meta       jsonb;
  v_slot       timestamptz;
BEGIN
  SELECT id INTO v_dept_id FROM public.departments WHERE slug = 'cardiology' LIMIT 1;

  INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
  VALUES
    (v_admin_uid, 'd6.admin@mediflow.invalid', now(), '{"full_name":"D6 Admin"}'),
    (v_deact_adm, 'd6.dadm@mediflow.invalid',  now(), '{"full_name":"D6 Inactive Admin"}'),
    (v_hd_uid,    'd6.hd@mediflow.invalid',    now(), '{"full_name":"D6 HelpDesk"}'),
    (v_doc_uid,   'd6.doc@mediflow.invalid',   now(), '{"full_name":"D6 Active Doc"}'),
    (v_pat_uid,   'd6.pat@mediflow.invalid',   now(), '{"full_name":"D6 Patient","date_of_birth":"1992-06-01","phone":"+91 98000 60001"}'),
    (v_prov_uid,  'd6.app1@mediflow.invalid',  now(), '{"full_name":"Dr. Applicant One"}');

  UPDATE public.profiles SET role = 'admin' WHERE id = v_admin_uid;
  UPDATE public.profiles SET role = 'admin', is_active = false WHERE id = v_deact_adm;
  UPDATE public.profiles SET role = 'receptionist' WHERE id = v_hd_uid;
  UPDATE public.profiles SET role = 'doctor' WHERE id = v_doc_uid;

  SELECT patient_id INTO v_pat_id
  FROM public.patient_account_access
  WHERE profile_id = v_pat_uid AND relationship = 'self' AND status = 'active';

  INSERT INTO public.doctors (id, profile_id, department_id, specialty, qualifications, license_number, status, accepts_bookings)
  VALUES (v_existing_d, v_doc_uid, v_dept_id, 'Cardiology', 'MBBS, MD', 'D6-EXIST-001', 'active', true);

  -- 1. Anonymous submission succeeds with normalization; raw table read denied
  SET LOCAL ROLE anon;
  v_res := public.submit_doctor_application(
    'Dr. Applicant One', '  D6.APP1@mediflow.invalid ', '+91 98000 70001',
    v_dept_id, 'Cardiology', 'MBBS, MD', '  kmc   99001 ', 9, 'Interventional cardiology'
  );
  v_app1_id := (v_res ->> 'id')::uuid;
  IF (v_res ->> 'status') <> 'pending' THEN
    RAISE EXCEPTION 'FAIL [D6-1a]: Expected pending status!';
  END IF;

  v_err := false;
  BEGIN
    PERFORM 1 FROM public.doctor_applications;
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6-1b]: anon read public.doctor_applications!'; END IF;

  -- Duplicate email rejected (case-insensitive)
  v_err := false;
  BEGIN
    PERFORM public.submit_doctor_application(
      'Dr. Dup Email', 'd6.app1@mediflow.invalid', '+91 98000 70002',
      v_dept_id, 'Cardiology', 'MBBS', 'KMC 99002', 5, NULL
    );
  EXCEPTION WHEN unique_violation THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6-1c]: Duplicate email application allowed!'; END IF;

  -- Duplicate normalized registration number rejected
  v_err := false;
  BEGIN
    PERFORM public.submit_doctor_application(
      'Dr. Dup License', 'd6.dup@mediflow.invalid', '+91 98000 70003',
      v_dept_id, 'Cardiology', 'MBBS', 'KMC 99001', 5, NULL
    );
  EXCEPTION WHEN unique_violation THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6-1d]: Duplicate license number application allowed!'; END IF;

  -- Invalid data rejected
  v_err := false;
  BEGIN
    PERFORM public.submit_doctor_application(
      'Dr. Bad Exp', 'd6.bad@mediflow.invalid', '+91 98000 70004',
      v_dept_id, 'Cardiology', 'MBBS', 'KMC 99004', -1, NULL
    );
  EXCEPTION WHEN invalid_parameter_value THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6-1e]: Negative experience years allowed!'; END IF;

  -- Second valid application (for rejection test)
  v_res := public.submit_doctor_application(
    'Dr. Applicant Two', 'd6.app2@mediflow.invalid', '+91 98000 70005',
    v_dept_id, 'Cardiology', 'MBBS, DNB', 'KMC 99005', 4, NULL
  );
  v_app2_id := (v_res ->> 'id')::uuid;

  -- Rate limit check: simulate 3 prior submissions within 24h for the same email; 4th is blocked
  RESET ROLE;
  INSERT INTO private.doctor_application_rate_limits (email_hash, created_at)
  VALUES
    (pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('d6.rate@mediflow.invalid', 'UTF8')), 'hex'), pg_catalog.now() - interval '1 hour'),
    (pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('d6.rate@mediflow.invalid', 'UTF8')), 'hex'), pg_catalog.now() - interval '30 minutes'),
    (pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('d6.rate@mediflow.invalid', 'UTF8')), 'hex'), pg_catalog.now() - interval '5 minutes');
  SET LOCAL ROLE anon;

  v_err := false;
  BEGIN
    PERFORM public.submit_doctor_application('Dr. Rate Test', 'd6.rate@mediflow.invalid', '+91 98000 70010', v_dept_id, 'Cardiology', 'MBBS', 'RATE-4', 1, NULL);
  EXCEPTION WHEN invalid_parameter_value THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6-1f]: Rate limit did not block 4th submission in 24h!'; END IF;

  -- Confirm license_number hidden from public_doctors_view (Decision 21)
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'public_doctors_view' AND column_name = 'license_number'
  ) THEN
    RAISE EXCEPTION 'FAIL [D6-1g]: public_doctors_view exposes license_number!';
  END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS [D6-1]: Anon intake, validation, dedupe, rate limit, denial & hidden license verified.';

  -- 2. Patient, Doctor, Help Desk & Inactive Admin denied from queue, review & provisioning RPCs
  FOR v_res IN
    SELECT jsonb_build_object('uid', uid, 'label', label)
    FROM (VALUES
      (v_pat_uid,   'patient'),
      (v_doc_uid,   'doctor'),
      (v_hd_uid,    'receptionist'),
      (v_deact_adm, 'deactivated_admin')
    ) AS t(uid, label)
  LOOP
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_res ->> 'uid', 'role', 'authenticated')::text, true);

    v_err := false;
    BEGIN
      PERFORM * FROM public.list_doctor_applications('pending');
    EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
    IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6-2a]: % listed doctor applications!', v_res ->> 'label'; END IF;

    v_err := false;
    BEGIN
      PERFORM public.review_doctor_application(v_app1_id, 'approved', 'unauthorized');
    EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
    IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6-2b]: % reviewed doctor application!', v_res ->> 'label'; END IF;

    v_err := false;
    BEGIN
      PERFORM public.complete_doctor_provisioning(v_app1_id, v_prov_uid, v_admin_uid);
    EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
    IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6-2c]: % called service_role provisioning RPC!', v_res ->> 'label'; END IF;
    RESET ROLE;
  END LOOP;
  RAISE NOTICE 'PASS [D6-2]: Patient, Doctor, Help Desk, and deactivated Admin blocked from review & provisioning.';

  -- 3. Admin self-review blocked; short rejection reason blocked; approve/reject keep provisioning separate
  INSERT INTO public.doctor_applications (id, applicant_email, full_name, phone, department_id, specialty, qualifications, license_number, status)
  VALUES ('a2000000-0000-0000-0000-000000000099', 'd6.admin@mediflow.invalid', 'Self Admin', '+91 98000 88888', v_dept_id, 'Cardiology', 'MBBS', 'SELF-LIC-1', 'pending')
  RETURNING id INTO v_self_app;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid::text, 'role', 'authenticated')::text, true);

  v_err := false;
  BEGIN
    PERFORM public.review_doctor_application(v_self_app, 'approved', 'Self approval');
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6-3a]: Admin approved own application!'; END IF;

  v_err := false;
  BEGIN
    PERFORM public.review_doctor_application(v_app2_id, 'rejected', 'no');
  EXCEPTION WHEN invalid_parameter_value THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6-3b]: Short rejection reason allowed!'; END IF;

  PERFORM public.review_doctor_application(v_app2_id, 'rejected', 'Registration could not be verified with council.');
  PERFORM public.review_doctor_application(v_app1_id, 'approved', 'Ready for server-side provisioning.');

  -- Re-review rejected
  v_err := false;
  BEGIN
    PERFORM public.review_doctor_application(v_app1_id, 'rejected', 'Attempted second decision');
  EXCEPTION WHEN invalid_parameter_value THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6-3c]: Previously reviewed application was re-reviewed!'; END IF;
  RESET ROLE;

  IF (SELECT provisioning_status FROM public.doctor_applications WHERE id = v_app1_id) <> 'not_started'
     OR (SELECT created_doctor_id FROM public.doctor_applications WHERE id = v_app1_id) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL [D6-3d]: Approval improperly auto-provisioned doctor!';
  END IF;
  RAISE NOTICE 'PASS [D6-3]: Admin review, self-review block, rejection check, and provisioning separation verified.';

  -- 4. Provisioning failure -> retry -> idempotent completion (as service_role / DB owner)
  v_claim := public.begin_doctor_provisioning(v_app1_id, v_admin_uid);
  IF (v_claim ->> 'state') <> 'ready' THEN RAISE EXCEPTION 'FAIL [D6-4a]: Expected ready claim!'; END IF;

  PERFORM public.fail_doctor_provisioning(v_app1_id, v_admin_uid, 'Simulated transient SMTP failure');
  IF (SELECT provisioning_status FROM public.doctor_applications WHERE id = v_app1_id) <> 'failed'
     OR (SELECT status FROM public.doctor_applications WHERE id = v_app1_id) <> 'approved' THEN
    RAISE EXCEPTION 'FAIL [D6-4b]: Failed provisioning did not preserve approved state for retry!';
  END IF;

  -- Retry succeeds
  v_claim := public.begin_doctor_provisioning(v_app1_id, v_admin_uid);
  v_comp1 := public.complete_doctor_provisioning(v_app1_id, v_prov_uid, v_admin_uid);
  v_comp2 := public.complete_doctor_provisioning(v_app1_id, v_prov_uid, v_admin_uid);
  IF (v_comp2 ->> 'idempotent_replay')::boolean IS DISTINCT FROM true
     OR (v_comp1 ->> 'doctor_id') <> (v_comp2 ->> 'doctor_id') THEN
    RAISE EXCEPTION 'FAIL [D6-4c]: Provisioning replay was not idempotent!';
  END IF;

  SELECT count(*) INTO v_count FROM public.doctors WHERE profile_id = v_prov_uid;
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL [D6-4d]: Duplicate doctor record created (%)!', v_count; END IF;
  IF (SELECT role FROM public.profiles WHERE id = v_prov_uid) <> 'doctor' THEN
    RAISE EXCEPTION 'FAIL [D6-4e]: Profile role not promoted to doctor!';
  END IF;
  RAISE NOTICE 'PASS [D6-4]: Provisioning failure, retry, and idempotent replay verified.';

  -- 5. Deactivated doctor hidden from public_doctors_view & cannot receive bookings
  UPDATE public.doctors
  SET status = 'deactivated', accepts_bookings = false, deactivated_at = now()
  WHERE id = v_existing_d;

  SELECT count(*) INTO v_count FROM public.public_doctors_view WHERE id = v_existing_d;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [D6-5a]: Deactivated doctor visible in public_doctors_view!'; END IF;

  v_slot := (
    (CASE WHEN EXTRACT(DOW FROM ((now() AT TIME ZONE 'Asia/Kolkata')::date + 2)) = 0
          THEN ((now() AT TIME ZONE 'Asia/Kolkata')::date + 3)
          ELSE ((now() AT TIME ZONE 'Asia/Kolkata')::date + 2)
     END)::text || ' 10:00:00'
  )::timestamp AT TIME ZONE 'Asia/Kolkata';

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat_uid::text, 'role', 'authenticated')::text, true);
  v_err := false;
  BEGIN
    PERFORM public.book_appointment(v_existing_d, v_slot, 30, v_pat_id, 'Test booking');
  EXCEPTION WHEN raise_exception THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [D6-5b]: Booking allowed for deactivated doctor!'; END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS [D6-5]: Deactivated doctors hidden publicly and blocked from bookings.';

  -- 6. Audit hygiene (no raw email/license in metadata) & queued notifications
  SELECT metadata INTO v_meta
  FROM public.audit_logs
  WHERE entity_id = v_app1_id AND action = 'doctor_application.approved';
  IF v_meta IS NULL OR v_meta::text ILIKE '%d6.app1%' OR v_meta::text ILIKE '%99001%' THEN
    RAISE EXCEPTION 'FAIL [D6-6a]: Audit metadata missing or leaked PII!';
  END IF;

  SELECT count(*) INTO v_count
  FROM public.notifications
  WHERE idempotency_key IN (
    'doctor_app:' || v_app1_id::text || ':approved',
    'doctor_app:' || v_app2_id::text || ':rejected',
    'doctor_app:' || v_app1_id::text || ':provisioned'
  );
  IF v_count <> 3 THEN RAISE EXCEPTION 'FAIL [D6-6b]: Expected 3 queued onboarding notifications, got %', v_count; END IF;
  RAISE NOTICE 'PASS [D6-6]: Audit hygiene and transactional outbox notifications verified.';
  RAISE NOTICE 'ALL PHASE 6 MILESTONE 1 DOCTOR ONBOARDING SECURITY TESTS PASSED.';
END;
$$;

ROLLBACK;
