-- MediFlow Phase 5 Milestone 2 — Identity-Change Review Security, Audit & Notification Tests
-- Runs inside a rolled-back transaction against local Supabase PostgreSQL.
-- Synthetic data only.

BEGIN;

DO $$
DECLARE
  v_admin_uid uuid := '90000000-0000-0000-0000-000000000001';
  v_hd_uid    uuid := '90000000-0000-0000-0000-000000000002';
  v_doc_uid   uuid := '90000000-0000-0000-0000-000000000003';
  v_pat_uid   uuid := '90000000-0000-0000-0000-000000000004';
  v_deact_hd  uuid := '90000000-0000-0000-0000-000000000005';
  v_pat_id    uuid;
  v_pat_code  text;
  v_req_name  uuid;
  v_req_dob   uuid;
  v_self_req  uuid;
  v_count     integer;
  v_err       boolean;
  v_meta      jsonb;
  v_notif     public.notifications%ROWTYPE;
BEGIN
  -- Create synthetic users
  INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
  VALUES
    (v_admin_uid, 'm2.admin@mediflow.invalid', now(), '{"full_name":"M2 Admin"}'),
    (v_hd_uid,    'm2.hd@mediflow.invalid',    now(), '{"full_name":"M2 HelpDesk"}'),
    (v_doc_uid,   'm2.doc@mediflow.invalid',   now(), '{"full_name":"M2 Doctor"}'),
    (v_deact_hd,  'm2.dhd@mediflow.invalid',   now(), '{"full_name":"M2 Inactive Staff"}'),
    (v_pat_uid,   'm2.pat@mediflow.invalid',   now(), '{"full_name":"Original Legal Name","date_of_birth":"1990-05-10","phone":"+91 98000 33333"}');

  UPDATE public.profiles SET role = 'admin' WHERE id = v_admin_uid;
  UPDATE public.profiles SET role = 'receptionist' WHERE id = v_hd_uid;
  UPDATE public.profiles SET role = 'doctor' WHERE id = v_doc_uid;
  UPDATE public.profiles SET role = 'receptionist', is_active = false WHERE id = v_deact_hd;

  SELECT patient_id INTO v_pat_id
  FROM public.patient_account_access
  WHERE profile_id = v_pat_uid AND relationship = 'self' AND status = 'active';
  SELECT patient_code INTO v_pat_code FROM public.patients WHERE id = v_pat_id;

  -- Patient submits name & DOB change requests
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat_uid::text, 'role', 'authenticated')::text, true);

  SELECT id INTO v_req_name FROM public.submit_patient_identity_change_request(
    'full_legal_name', 'Updated Legal Name', 'Legal name update per marriage certificate', 'Ref #MC-2026'
  );
  SELECT id INTO v_req_dob FROM public.submit_patient_identity_change_request(
    'date_of_birth', '1990-05-15', 'Typo during initial online registration'
  );

  -- 1. Patient cannot list staff queue or approve/reject requests
  v_err := false;
  BEGIN
    PERFORM * FROM public.list_patient_identity_change_requests('pending');
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [M2-1a]: Patient listed staff review queue!'; END IF;

  v_err := false;
  BEGIN
    PERFORM public.review_patient_identity_change_request(v_req_name, 'approved', 'self approve');
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [M2-1b]: Patient approved own identity request!'; END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS [M2-1]: Patient blocked from staff queue and review RPC.';

  -- 2. Doctor cannot list staff queue or approve/reject requests
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_doc_uid::text, 'role', 'authenticated')::text, true);

  v_err := false;
  BEGIN
    PERFORM * FROM public.list_patient_identity_change_requests('pending');
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [M2-2a]: Doctor listed staff review queue!'; END IF;

  v_err := false;
  BEGIN
    PERFORM public.review_patient_identity_change_request(v_req_name, 'approved', 'doc approve');
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [M2-2b]: Doctor approved identity request!'; END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS [M2-2]: Doctor blocked from staff queue and review RPC.';

  -- 3. Deactivated staff cannot review requests
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_deact_hd::text, 'role', 'authenticated')::text, true);
  v_err := false;
  BEGIN
    PERFORM public.review_patient_identity_change_request(v_req_name, 'approved', 'inactive staff');
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [M2-3]: Deactivated staff reviewed request!'; END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS [M2-3]: Deactivated staff rejected by review RPC.';

  -- 4. Help Desk lists pending, rejects short/empty rejection comment, then rejects DOB request
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hd_uid::text, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_count FROM public.list_patient_identity_change_requests('pending');
  IF v_count <> 2 THEN RAISE EXCEPTION 'FAIL [M2-4a]: Help Desk expected 2 pending, saw %', v_count; END IF;

  v_err := false;
  BEGIN
    PERFORM public.review_patient_identity_change_request(v_req_dob, 'rejected', 'no');
  EXCEPTION WHEN invalid_parameter_value THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [M2-4b]: Short rejection comment allowed!'; END IF;

  PERFORM public.review_patient_identity_change_request(
    v_req_dob, 'rejected', 'Supporting verification does not match hospital records.'
  );
  IF (SELECT date_of_birth FROM public.patients WHERE id = v_pat_id) <> '1990-05-10'::date THEN
    RAISE EXCEPTION 'FAIL [M2-4c]: Rejected DOB request mutated patient DOB!';
  END IF;

  -- Already reviewed request cannot be reviewed again
  v_err := false;
  BEGIN
    PERFORM public.review_patient_identity_change_request(v_req_dob, 'approved', 'Re-review attempt');
  EXCEPTION WHEN invalid_parameter_value THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [M2-4d]: Previously reviewed request was reviewed again!'; END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS [M2-4]: Help Desk queue, rejection comment check, identity preservation, and no-re-review verified.';

  -- 5. Admin lists pending (1 left), cannot self-review own request, approves name change request
  INSERT INTO public.patients (id, full_legal_name, date_of_birth, email, mobile_number)
  VALUES ('91000000-0000-0000-0000-000000000099', 'Admin Self', '1988-01-01', 'm2.admin@mediflow.invalid', '9000099999');
  INSERT INTO public.patient_identity_change_requests (id, patient_id, requested_by, field_name, current_value, requested_value, reason)
  VALUES ('92000000-0000-0000-0000-000000000099', '91000000-0000-0000-0000-000000000099', v_admin_uid, 'full_legal_name', 'Admin Self', 'Admin Renamed', 'Self test request')
  RETURNING id INTO v_self_req;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid::text, 'role', 'authenticated')::text, true);

  v_err := false;
  BEGIN
    PERFORM public.review_patient_identity_change_request(v_self_req, 'approved', 'Self approval attempt');
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [M2-5a]: Reviewer approved own request!'; END IF;

  PERFORM public.review_patient_identity_change_request(v_req_name, 'approved', 'Verified certificate in person.');
  RESET ROLE;

  IF (SELECT full_legal_name FROM public.patients WHERE id = v_pat_id) <> 'Updated Legal Name' THEN
    RAISE EXCEPTION 'FAIL [M2-5b]: Approved name request did not update patients.full_legal_name!';
  END IF;
  IF (SELECT patient_code FROM public.patients WHERE id = v_pat_id) <> v_pat_code THEN
    RAISE EXCEPTION 'FAIL [M2-5c]: Approval mutated patient_code!';
  END IF;
  IF (SELECT full_name FROM public.profiles WHERE id = v_pat_uid) <> 'Updated Legal Name' THEN
    RAISE EXCEPTION 'FAIL [M2-5d]: Approval did not sync profiles.full_name!';
  END IF;
  RAISE NOTICE 'PASS [M2-5]: Admin approval updated exact field, preserved Patient ID, synced profile, and blocked self-review.';

  -- 6. Help Desk direct UPDATE on patients.full_legal_name still blocked
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_hd_uid::text, 'role', 'authenticated')::text, true);
  v_err := false;
  BEGIN
    UPDATE public.patients SET full_legal_name = 'Direct Bypass' WHERE id = v_pat_id;
  EXCEPTION WHEN insufficient_privilege THEN v_err := true; END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL [M2-6]: Direct UPDATE bypassed identity trigger!'; END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS [M2-6]: Direct identity column UPDATE still strictly blocked.';

  -- 7. Audit log integrity (no sensitive identity values stored in metadata) & queued notifications
  SELECT metadata INTO v_meta
  FROM public.audit_logs
  WHERE entity_id = v_req_name AND action = 'patient.identity_change_approved';
  IF v_meta IS NULL THEN RAISE EXCEPTION 'FAIL [M2-7a]: Missing approved audit log!'; END IF;
  IF v_meta::text ILIKE '%Updated Legal Name%' OR v_meta::text ILIKE '%Original Legal Name%' THEN
    RAISE EXCEPTION 'FAIL [M2-7b]: Audit metadata leaked sensitive identity values!';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.audit_logs
    WHERE entity_id = v_req_dob AND action = 'patient.identity_change_rejected' AND actor_id = v_hd_uid
  ) THEN
    RAISE EXCEPTION 'FAIL [M2-7c]: Missing rejected audit log!';
  END IF;

  SELECT * INTO v_notif FROM public.notifications WHERE idempotency_key = 'identity_change:' || v_req_name::text || ':approved';
  IF NOT FOUND OR v_notif.recipient_email <> 'm2.pat@mediflow.invalid' OR v_notif.status <> 'pending' THEN
    RAISE EXCEPTION 'FAIL [M2-7d]: Missing queued approval email notification!';
  END IF;

  SELECT * INTO v_notif FROM public.notifications WHERE idempotency_key = 'identity_change:' || v_req_dob::text || ':rejected';
  IF NOT FOUND OR v_notif.payload ->> 'review_notes' IS NULL THEN
    RAISE EXCEPTION 'FAIL [M2-7e]: Missing queued rejection email notification with explanation!';
  END IF;

  RAISE NOTICE 'PASS [M2-7]: Audit metadata hygiene and outbox notifications verified.';
  RAISE NOTICE 'ALL PHASE 5 MILESTONE 2 IDENTITY REVIEW SECURITY TESTS PASSED.';
END;
$$;

ROLLBACK;
