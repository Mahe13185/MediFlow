-- MediFlow Phase 11 — Secure Document Management SQL Security Suite
-- Tests: patient isolation, hide-without-delete, doctor post-consult window (unset / inside / outside),
-- Help Desk access & audit logs, Admin metadata-only oversight (download blocked),
-- anon denial, service_role-only guards, idempotency, and server-generated path format.
-- Runs inside a rolled-back transaction (synthetic data only).

\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
  v_pat1_uid  uuid := 'b0000000-0000-4000-8000-000000000001';
  v_pat2_uid  uuid := 'b0000000-0000-4000-8000-000000000002';
  v_doc_uid   uuid := 'b0000000-0000-4000-8000-000000000003';
  v_rec_uid   uuid := 'b0000000-0000-4000-8000-000000000004';
  v_adm_uid   uuid := 'b0000000-0000-4000-8000-000000000005';
  v_dept_id   uuid;
  v_doc_id    uuid;
  v_pat1_id   uuid;
  v_pat2_id   uuid;
  v_appt_old  uuid;
  v_auth_res  jsonb;
  v_doc1_id   uuid;
  v_doc_cons  uuid;
  v_dl_res    jsonb;
  v_cnt       integer;
  v_raised    boolean;
BEGIN
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES
    (v_pat1_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p11.p1@mediflow.invalid',  crypt('Pass123456', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
    (v_pat2_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p11.p2@mediflow.invalid',  crypt('Pass123456', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
    (v_doc_uid,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p11.doc@mediflow.invalid', crypt('Pass123456', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
    (v_rec_uid,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p11.rec@mediflow.invalid', crypt('Pass123456', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
    (v_adm_uid,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p11.adm@mediflow.invalid', crypt('Pass123456', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now());

  UPDATE public.profiles SET role = 'doctor', full_name = 'Dr. P11' WHERE id = v_doc_uid;
  UPDATE public.profiles SET role = 'receptionist', full_name = 'P11 Desk' WHERE id = v_rec_uid;
  UPDATE public.profiles SET role = 'admin', full_name = 'P11 Admin' WHERE id = v_adm_uid;

  SELECT id INTO v_dept_id FROM public.departments WHERE slug = 'cardiology' LIMIT 1;
  INSERT INTO public.doctors (profile_id, department_id, doctor_code, specialty, qualifications, license_number, status, accepts_bookings)
  VALUES (v_doc_uid, v_dept_id, 'DR-P11-001', 'Cardiology', 'MBBS, MD', 'LIC-P11-001', 'active', true)
  RETURNING id INTO v_doc_id;

  INSERT INTO public.patients (patient_code, full_legal_name, date_of_birth, mobile_number, email, created_by)
  VALUES ('MF-2026-991101', 'P11 Patient One', date '1990-01-01', '+91 98111 00001', 'p11.p1@mediflow.invalid', v_pat1_uid)
  RETURNING id INTO v_pat1_id;
  INSERT INTO public.patients (patient_code, full_legal_name, date_of_birth, mobile_number, email, created_by)
  VALUES ('MF-2026-991102', 'P11 Patient Two', date '1991-02-02', '+91 98111 00002', 'p11.p2@mediflow.invalid', v_pat2_uid)
  RETURNING id INTO v_pat2_id;

  INSERT INTO public.patient_account_access (profile_id, patient_id, relationship, authorization_type, is_primary, can_view_records, can_book, can_manage_documents, status)
  VALUES
    (v_pat1_uid, v_pat1_id, 'self', 'self', true, true, true, true, 'active'),
    (v_pat2_uid, v_pat2_id, 'self', 'self', true, true, true, true, 'active');

  -- Completed appointment 5 days ago (tests post-consultation window rules!)
  INSERT INTO public.appointments (patient_id, doctor_id, department_id, slot_start, slot_end, duration_minutes, buffer_minutes_snapshot, blocked_range, status, booking_source, booked_by)
  VALUES (
    v_pat1_id, v_doc_id, v_dept_id,
    now() - interval '5 days', now() - interval '5 days' + interval '30 minutes',
    30, 10, tstzrange(now() - interval '5 days', now() - interval '5 days' + interval '40 minutes', '[)'),
    'completed', 'patient_portal', v_pat1_uid
  )
  RETURNING id INTO v_appt_old;

  -- ===========================================================================
  -- T1: Authorize upload (server-generated opaque path + idempotency + validation)
  -- ===========================================================================
  v_auth_res := public.authorize_document_upload(
    v_pat1_uid, 'patient', v_pat1_id, v_appt_old, 'lab_report', 'Blood Report',
    'report.pdf', 'application/pdf', 1024, 'p11-idem-1'
  );
  v_doc1_id := (v_auth_res ->> 'document_id')::uuid;
  ASSERT (v_auth_res ->> 'storage_path') LIKE 'patients/' || v_pat1_id::text || '/' || v_doc1_id::text || '/%.pdf',
    'FAIL [T1a]: unexpected server-generated storage path';

  -- Idempotency replay returns same document_id
  v_auth_res := public.authorize_document_upload(
    v_pat1_uid, 'patient', v_pat1_id, v_appt_old, 'lab_report', 'Blood Report',
    'report.pdf', 'application/pdf', 1024, 'p11-idem-1'
  );
  ASSERT (v_auth_res ->> 'idempotent_replay')::boolean = true AND (v_auth_res ->> 'document_id')::uuid = v_doc1_id,
    'FAIL [T1b]: idempotent replay failed';

  -- Oversized (>10MB) rejected
  v_raised := false;
  BEGIN
    PERFORM public.authorize_document_upload(
      v_pat1_uid, 'patient', v_pat1_id, NULL, 'other', 'Too Big', 'big.pdf', 'application/pdf', 10485761, NULL
    );
  EXCEPTION WHEN SQLSTATE '22023' THEN v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T1c]: file > 10MB must be rejected';

  -- Cross-patient upload rejected
  v_raised := false;
  BEGIN
    PERFORM public.authorize_document_upload(
      v_pat2_uid, 'patient', v_pat1_id, NULL, 'other', 'Evil', 'evil.pdf', 'application/pdf', 100, NULL
    );
  EXCEPTION WHEN SQLSTATE '42501' THEN v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T1d]: cross-patient upload must be denied';

  -- Finalize patient document
  PERFORM public.finalize_document_upload(v_doc1_id, v_pat1_uid, true, 1024, repeat('a', 64), NULL);
  RAISE NOTICE 'PASS [T1]: Upload authorization, path safety, idempotency, size, and cross-patient blocks verified.';

  -- ===========================================================================
  -- T2: Doctor post-consultation window (NULL denied, 3d expired denied, 10d allowed)
  -- ===========================================================================
  UPDATE public.hospital_settings SET doctor_post_consult_access_days = NULL WHERE id = 1;
  v_raised := false;
  BEGIN
    PERFORM public.authorize_document_download(v_doc1_id, v_doc_uid, 'doctor', 'download');
  EXCEPTION WHEN SQLSTATE '42501' THEN v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T2a]: doctor must be denied when post-consult window is unset (NULL)';

  UPDATE public.hospital_settings SET doctor_post_consult_access_days = 3 WHERE id = 1;
  v_raised := false;
  BEGIN
    PERFORM public.authorize_document_download(v_doc1_id, v_doc_uid, 'doctor', 'download');
  EXCEPTION WHEN SQLSTATE '42501' THEN v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T2b]: doctor must be denied outside 3-day post-consult window (appt was 5 days ago)';

  UPDATE public.hospital_settings SET doctor_post_consult_access_days = 10 WHERE id = 1;
  v_dl_res := public.authorize_document_download(v_doc1_id, v_doc_uid, 'doctor', 'download');
  ASSERT (v_dl_res ->> 'document_id')::uuid = v_doc1_id, 'FAIL [T2c]: doctor should access inside 10-day window';

  -- Doctor uploads consultation document inside active window
  v_auth_res := public.authorize_document_upload(
    v_doc_uid, 'doctor', v_pat1_id, v_appt_old, 'prescription', 'Consult Rx', 'rx.pdf', 'application/pdf', 512, NULL
  );
  v_doc_cons := (v_auth_res ->> 'document_id')::uuid;
  PERFORM public.finalize_document_upload(v_doc_cons, v_doc_uid, true, 512, repeat('b', 64), NULL);
  RAISE NOTICE 'PASS [T2]: Doctor post-consultation window (NULL / expired / active) strictly enforced.';

  -- ===========================================================================
  -- T3: Help Desk audited download (patient-uploaded only) & Admin metadata-only block
  -- ===========================================================================
  v_dl_res := public.authorize_document_download(v_doc1_id, v_rec_uid, 'receptionist', 'download');
  ASSERT (v_dl_res ->> 'document_id')::uuid = v_doc1_id, 'FAIL [T3a]: Help Desk must access patient-uploaded document';

  SELECT count(*) INTO v_cnt FROM public.audit_logs
  WHERE action = 'document.signed_url_issued' AND actor_id = v_rec_uid AND entity_id = v_doc1_id AND patient_id = v_pat1_id;
  ASSERT v_cnt = 1, 'FAIL [T3b]: Help Desk download must be audited with actor/doc/patient';

  -- Help Desk cannot download doctor consultation doc (restricted to patient-uploaded docs)
  v_raised := false;
  BEGIN
    PERFORM public.authorize_document_download(v_doc_cons, v_rec_uid, 'receptionist', 'download');
  EXCEPTION WHEN SQLSTATE '42501' THEN v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T3c]: Help Desk must not download consultation-only document';

  -- Admin metadata-only oversight cannot download raw document contents
  v_raised := false;
  BEGIN
    PERFORM public.authorize_document_download(v_doc1_id, v_adm_uid, 'admin', 'download');
  EXCEPTION WHEN SQLSTATE '42501' THEN v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T3d]: Admin metadata oversight must be denied raw document download';

  RAISE NOTICE 'PASS [T3]: Help Desk audited access and Admin metadata-only boundary verified.';

  -- ===========================================================================
  -- T4: Cross-patient isolation, hide-without-delete, anon & service_role RPC blocks
  -- ===========================================================================
  v_raised := false;
  BEGIN
    PERFORM public.authorize_document_download(v_doc1_id, v_pat2_uid, 'patient', 'download');
  EXCEPTION WHEN SQLSTATE '42501' THEN v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T4a]: Patient 2 must not download Patient 1 document';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat1_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  SELECT count(*) INTO v_cnt FROM public.list_my_documents();
  ASSERT v_cnt = 2, 'FAIL [T4b]: Patient 1 should see 2 verified documents';

  PERFORM public.hide_my_document(v_doc1_id);
  SELECT count(*) INTO v_cnt FROM public.list_my_documents();
  ASSERT v_cnt = 1, 'FAIL [T4c]: Hidden document must disappear from patient list';

  -- Direct call to service_role-only RPC must fail
  v_raised := false;
  BEGIN
    PERFORM public.authorize_document_download(v_doc_cons, v_pat1_uid, 'patient', 'download');
  EXCEPTION WHEN insufficient_privilege THEN v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T4d]: authenticated must not execute service_role RPC';
  RESET ROLE;

  -- Verify underlying row was preserved (not deleted!)
  SELECT count(*) INTO v_cnt FROM public.documents WHERE id = v_doc1_id AND removed_at IS NOT NULL;
  ASSERT v_cnt = 1, 'FAIL [T4e]: Hidden document row must be preserved in DB';

  -- Verify zero signed URLs in audit_logs
  SELECT count(*) INTO v_cnt FROM public.audit_logs WHERE metadata::text ILIKE '%token=%' OR summary ILIKE '%signed_url=%';
  ASSERT v_cnt = 0, 'FAIL [T4f]: Signed URL leaked into audit_logs!';

  -- Reset window back to NULL
  UPDATE public.hospital_settings SET doctor_post_consult_access_days = NULL WHERE id = 1;

  SET LOCAL ROLE anon;
  v_raised := false;
  BEGIN
    PERFORM * FROM public.list_my_documents();
  EXCEPTION WHEN insufficient_privilege THEN v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T4g]: anon must not execute list_my_documents';
  RESET ROLE;

  RAISE NOTICE 'PASS [T4]: Cross-patient isolation, soft-hide preservation, anon & service_role blocks verified.';
  RAISE NOTICE '=== ALL PHASE 11 DOCUMENT SECURITY SQL TESTS PASSED ===';
END;
$$;

ROLLBACK;
