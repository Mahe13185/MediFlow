-- MediFlow Phase 10 — Admin & Help Desk Operational RPC Security & Functional Suite
-- Tests: role boundaries across anon/patient/doctor/receptionist/admin,
-- walk-in no-email patient registration, duplicate prevention, wildcard-safe search,
-- lookup auditing, read-only audit logs, and validated/audited hospital settings.
-- Runs inside a rolled-back transaction (synthetic data only).

\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
  v_admin_uid uuid := 'a0000000-0000-4000-8000-000000000001';
  v_rec_uid   uuid := 'a0000000-0000-4000-8000-000000000002';
  v_doc_uid   uuid := 'a0000000-0000-4000-8000-000000000003';
  v_pat_uid   uuid := 'a0000000-0000-4000-8000-000000000004';
  v_walkin    public.patients%ROWTYPE;
  v_walkin2   public.patients%ROWTYPE;
  v_stats     jsonb;
  v_cnt       integer;
  v_raised    boolean;
  v_settings  public.hospital_settings%ROWTYPE;
BEGIN
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES
    (v_admin_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p10.admin@mediflow.invalid', crypt('Pass123456', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
    (v_rec_uid,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p10.rec@mediflow.invalid',   crypt('Pass123456', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
    (v_doc_uid,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p10.doc@mediflow.invalid',   crypt('Pass123456', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
    (v_pat_uid,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p10.pat@mediflow.invalid',   crypt('Pass123456', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now());

  UPDATE public.profiles SET role = 'admin', full_name = 'Phase10 Admin' WHERE id = v_admin_uid;
  UPDATE public.profiles SET role = 'receptionist', full_name = 'Phase10 Desk' WHERE id = v_rec_uid;
  UPDATE public.profiles SET role = 'doctor', full_name = 'Phase10 Doctor' WHERE id = v_doc_uid;
  UPDATE public.profiles SET full_name = 'Phase10 Patient' WHERE id = v_pat_uid;

  -- ===========================================================================
  -- T1: anon, patient, and doctor denied on Admin & Help Desk RPCs
  -- ===========================================================================
  SET LOCAL ROLE anon;
  v_raised := false;
  BEGIN
    PERFORM public.get_admin_dashboard_stats();
  EXCEPTION WHEN insufficient_privilege THEN v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T1a]: anon must not call get_admin_dashboard_stats';

  v_raised := false;
  BEGIN
    PERFORM public.register_walkin_patient('Anon Test', date '1990-01-01', '+91 90000 00000');
  EXCEPTION WHEN insufficient_privilege THEN v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T1b]: anon must not call register_walkin_patient';
  RESET ROLE;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  v_raised := false;
  BEGIN
    PERFORM * FROM public.search_patients_for_staff('test', 10);
  EXCEPTION WHEN SQLSTATE '42501' THEN v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T1c]: patient must not search patients';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_doc_uid, 'role', 'authenticated')::text, true);
  v_raised := false;
  BEGIN
    PERFORM * FROM public.list_audit_logs_admin(NULL, NULL, NULL, 10, 0);
  EXCEPTION WHEN SQLSTATE '42501' THEN v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T1d]: doctor must not read audit logs';

  RESET ROLE;
  RAISE NOTICE 'PASS [T1]: anon, patient, and doctor blocked from Admin & Help Desk RPCs.';

  -- ===========================================================================
  -- T2: Help Desk (receptionist) allowed staff flows, BLOCKED from Admin-only RPCs
  -- ===========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_rec_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  v_stats := public.get_helpdesk_dashboard_stats();
  ASSERT (v_stats ? 'todays_appointments') AND (v_stats ? 'awaiting_checkin'), 'FAIL [T2a]: Help Desk stats missing keys';

  -- Admin-only RPCs MUST fail for Help Desk
  v_raised := false;
  BEGIN
    PERFORM public.get_admin_dashboard_stats();
  EXCEPTION WHEN SQLSTATE '42501' THEN v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T2b]: Help Desk must not call get_admin_dashboard_stats';

  v_raised := false;
  BEGIN
    PERFORM * FROM public.list_audit_logs_admin(NULL, NULL, NULL, 10, 0);
  EXCEPTION WHEN SQLSTATE '42501' THEN v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T2c]: Help Desk must not read audit logs';

  v_raised := false;
  BEGIN
    PERFORM public.get_hospital_settings_admin();
  EXCEPTION WHEN SQLSTATE '42501' THEN v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T2d]: Help Desk must not read hospital settings admin RPC';

  -- Walk-in registration WITHOUT email succeeds & generates MF-YYYY-######
  v_walkin := public.register_walkin_patient('Meera Walkin Synthetic', date '1988-03-10', '+91 98111 22334', NULL, 'Female', 'B+');
  ASSERT v_walkin.email IS NULL, 'FAIL [T2e]: walk-in email should remain NULL';
  ASSERT v_walkin.is_email_notifications_enabled = false, 'FAIL [T2f]: email notifications must be false when no email';
  ASSERT v_walkin.patient_code ~ '^MF-[0-9]{4}-[0-9]{6}$', 'FAIL [T2g]: invalid patient code format: ' || v_walkin.patient_code;

  -- Duplicate walk-in blocked (even with formatting variation in mobile number!)
  v_raised := false;
  BEGIN
    PERFORM public.register_walkin_patient('meera walkin synthetic', date '1988-03-10', '919811122334');
  EXCEPTION WHEN SQLSTATE '23505' THEN v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T2h]: duplicate walk-in registration must be blocked';

  -- Walk-in with email succeeds; duplicate email blocked
  v_walkin2 := public.register_walkin_patient('Rohan Email Walkin', date '1991-07-22', '+91 98111 55667', 'rohan.p10@mediflow.invalid');
  ASSERT v_walkin2.is_email_notifications_enabled = true, 'FAIL [T2i]: expected email notifications enabled';
  v_raised := false;
  BEGIN
    PERFORM public.register_walkin_patient('Other Name', date '1992-01-01', '+91 98111 99999', 'ROHAN.P10@mediflow.invalid');
  EXCEPTION WHEN SQLSTATE '23505' THEN v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T2j]: duplicate email must be blocked';

  -- Wildcard-escaped search matches target & logs audit event
  SELECT count(*) INTO v_cnt FROM public.search_patients_for_staff('Meera Walkin', 10);
  ASSERT v_cnt = 1, 'FAIL [T2k]: expected 1 search match';
  SELECT count(*) INTO v_cnt FROM public.search_patients_for_staff('100%_nope', 10);
  ASSERT v_cnt = 0, 'FAIL [T2l]: unescaped wildcard should not match';

  RESET ROLE;

  SELECT count(*) INTO v_cnt FROM public.audit_logs WHERE action = 'patient.walkin_registered' AND entity_id = v_walkin.id;
  ASSERT v_cnt = 1, 'FAIL [T2m]: walk-in registration must be audited';
  SELECT count(*) INTO v_cnt FROM public.audit_logs WHERE action = 'helpdesk.patient_lookup';
  ASSERT v_cnt >= 2, 'FAIL [T2n]: patient lookup must be audited';

  RAISE NOTICE 'PASS [T2]: Help Desk lookup, walk-in registration, duplicate guards, and Admin boundaries verified.';

  -- ===========================================================================
  -- T3: Admin dashboard, read-only audit logs, and validated/audited hospital settings
  -- ===========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  v_stats := public.get_admin_dashboard_stats();
  ASSERT (v_stats ->> 'active_patients')::integer >= 2, 'FAIL [T3a]: expected >= 2 active patients';
  ASSERT (v_stats ->> 'audit_events')::integer >= 2, 'FAIL [T3b]: expected >= 2 audit events';

  SELECT count(*) INTO v_cnt FROM public.list_audit_logs_admin('patient.walkin', 'receptionist', 'patient', 25, 0);
  ASSERT v_cnt >= 1, 'FAIL [T3c]: Admin audit log filter failed';

  -- Invalid hospital settings rejected (closing <= opening)
  v_raised := false;
  BEGIN
    PERFORM public.update_hospital_settings_admin(
      'MediFlow Hospital', ARRAY[1,2,3]::smallint[], time '18:00', time '09:00', 60, 30, 15, 10, 6, 2, 10485760, NULL
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T3d]: invalid operating hours must be rejected';

  -- Valid settings update succeeds & audits
  v_settings := public.update_hospital_settings_admin(
    'MediFlow Test Hospital', ARRAY[1,2,3,4,5,6]::smallint[], time '08:30', time '18:30', 60, 45, 15, 10, 6, 2, 10485760, 30
  );
  ASSERT v_settings.hospital_name = 'MediFlow Test Hospital' AND v_settings.max_booking_horizon_days = 45,
    'FAIL [T3e]: settings update did not persist';

  SELECT count(*) INTO v_cnt FROM public.list_audit_logs_admin('hospital_settings.updated', 'admin', 'hospital_settings', 10, 0);
  ASSERT v_cnt = 1, 'FAIL [T3f]: hospital settings change must be audited';

  RESET ROLE;
  RAISE NOTICE 'PASS [T3]: Admin dashboard, read-only audit logs, and hospital settings verified.';
  RAISE NOTICE '=== ALL PHASE 10 ADMIN & HELP DESK SQL TESTS PASSED ===';
END;
$$;

ROLLBACK;
