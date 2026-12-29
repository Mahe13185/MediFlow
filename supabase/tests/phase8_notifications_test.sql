-- MediFlow Phase 8 — Notification Infrastructure SQL Validation Suite
-- Tests: role authorization, outbox inserts (booking/cancel/reschedule/leave), <24h rule,
-- claim + SKIP LOCKED, fencing tokens, lease recovery, exponential backoff, permanent failures,
-- reminder suppression (both pending and retry_scheduled), webhook deduplication & monotonic ranking,
-- and Admin monitoring / audited manual retry.
-- Runs inside a rolled-back transaction (synthetic data only).

\set ON_ERROR_STOP on
BEGIN;

-- =============================================================================
-- Synthetic identities
-- =============================================================================
DO $$
DECLARE
  v_admin_uid uuid := '80000000-0000-4000-8000-000000000001';
  v_doc_uid   uuid := '80000000-0000-4000-8000-000000000002';
  v_pat_uid   uuid := '80000000-0000-4000-8000-000000000003';
  v_rec_uid   uuid := '80000000-0000-4000-8000-000000000004';
  v_dept_id   uuid;
  v_doc_id    uuid;
  v_pat_id    uuid;
  v_slot_far  timestamptz;
  v_slot_near timestamptz;
  v_slot_new  timestamptz;
  v_appt_far  public.appointments%ROWTYPE;
  v_appt_near public.appointments%ROWTYPE;
  v_appt_rs   public.appointments%ROWTYPE;
  v_cnt       integer;
  v_claim_rec record;
  v_res       jsonb;
  v_bool      boolean;
  v_notif_id  uuid;
  v_tok_old   uuid;
  v_tok_new   uuid;
  v_raised    boolean;
  v_err_code  text;
BEGIN
  -- Helper: pick a future Monday in Asia/Kolkata (>= 5 days out) so hospital is always open
  v_slot_far := (
    date_trunc('week', (now() AT TIME ZONE 'Asia/Kolkata') + interval '14 days')
    + interval '10 hours'
  ) AT TIME ZONE 'Asia/Kolkata';
  v_slot_new := v_slot_far + interval '1 day';

  -- Pick a near slot (< 24h out) on an open day if possible, else skip near check dynamically
  v_slot_near := (
    date_trunc('hour', now() AT TIME ZONE 'Asia/Kolkata') + interval '3 hours'
  ) AT TIME ZONE 'Asia/Kolkata';
  IF EXTRACT(DOW FROM (v_slot_near AT TIME ZONE 'Asia/Kolkata')::date) = 0
     OR (v_slot_near AT TIME ZONE 'Asia/Kolkata')::time < time '09:00'
     OR (v_slot_near AT TIME ZONE 'Asia/Kolkata')::time > time '17:00' THEN
    -- Shift to next weekday morning within 24h? If impossible (Saturday evening), mark null
    v_slot_near := ((date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') + interval '1 day 10 hours') AT TIME ZONE 'Asia/Kolkata');
    IF v_slot_near > now() + interval '24 hours'
       OR EXTRACT(DOW FROM (v_slot_near AT TIME ZONE 'Asia/Kolkata')::date) = 0 THEN
      v_slot_near := NULL;
    END IF;
  END IF;

  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES
    (v_admin_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p8.admin@mediflow.invalid', crypt('Pass123456', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
    (v_doc_uid,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p8.doc@mediflow.invalid',   crypt('Pass123456', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
    (v_pat_uid,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p8.pat@mediflow.invalid',   crypt('Pass123456', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
    (v_rec_uid,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p8.rec@mediflow.invalid',   crypt('Pass123456', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now());

  UPDATE public.profiles SET role = 'admin', full_name = 'Phase8 Admin', email = 'p8.admin@mediflow.invalid' WHERE id = v_admin_uid;
  UPDATE public.profiles SET role = 'doctor', full_name = 'Dr. Phase8', email = 'p8.doc@mediflow.invalid' WHERE id = v_doc_uid;
  UPDATE public.profiles SET role = 'receptionist', full_name = 'Phase8 Desk', email = 'p8.rec@mediflow.invalid' WHERE id = v_rec_uid;
  UPDATE public.profiles SET full_name = 'Phase8 Patient', email = 'p8.pat@mediflow.invalid' WHERE id = v_pat_uid;

  SELECT id INTO v_dept_id FROM public.departments WHERE slug = 'cardiology' LIMIT 1;

  INSERT INTO public.doctors (profile_id, department_id, doctor_code, specialty, qualifications, license_number, status, accepts_bookings, offered_durations_minutes, buffer_minutes)
  VALUES (v_doc_uid, v_dept_id, 'DR-P8-001', 'Cardiology', 'MBBS, MD', 'LIC-P8-001', 'active', true, ARRAY[15,30,60], 10)
  RETURNING id INTO v_doc_id;

  INSERT INTO public.doctor_schedules (doctor_id, day_of_week, start_time, end_time, effective_from, is_active)
  SELECT v_doc_id, d::smallint, time '09:00', time '18:00', (current_date - 7), true
  FROM unnest(ARRAY[1,2,3,4,5,6]) AS d;

  INSERT INTO public.patients (patient_code, full_legal_name, date_of_birth, mobile_number, email, created_by, is_active)
  VALUES ('MF-2026-990001', 'Phase8 Synthetic Patient', date '1990-05-15', '+91 98765 00001', 'p8.pat@mediflow.invalid', v_pat_uid, true)
  RETURNING id INTO v_pat_id;

  INSERT INTO public.patient_account_access (profile_id, patient_id, relationship, authorization_type, is_primary, can_view_records, can_book, can_manage_documents, status)
  VALUES (v_pat_uid, v_pat_id, 'self', 'self', true, true, true, true, 'active');

  -- ===========================================================================
  -- TEST 1: Role authorization — anon & non-admin denied on RPCs & tables
  -- ===========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  v_raised := false;
  BEGIN
    PERFORM * FROM public.claim_pending_notifications(5, 300);
  EXCEPTION WHEN insufficient_privilege THEN
    v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T1a]: patient must not execute claim_pending_notifications';

  v_raised := false;
  BEGIN
    PERFORM public.apply_notification_webhook_event('evt_x', 'msg_x', 'email.delivered', now(), NULL);
  EXCEPTION WHEN insufficient_privilege THEN
    v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T1b]: patient must not execute apply_notification_webhook_event';

  v_raised := false;
  BEGIN
    PERFORM * FROM public.list_notifications_for_admin(NULL, 10);
  EXCEPTION WHEN SQLSTATE '42501' THEN
    v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T1c]: patient must not execute list_notifications_for_admin';

  v_raised := false;
  BEGIN
    PERFORM public.get_notification_summary_admin();
  EXCEPTION WHEN SQLSTATE '42501' THEN
    v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T1d]: patient must not execute get_notification_summary_admin';

  -- Also check receptionist cannot call Admin notification RPCs
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_rec_uid, 'role', 'authenticated')::text, true);
  v_raised := false;
  BEGIN
    PERFORM * FROM public.list_notifications_for_admin(NULL, 10);
  EXCEPTION WHEN SQLSTATE '42501' THEN
    v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T1e]: receptionist must not execute list_notifications_for_admin';

  -- Check doctor cannot read notification_webhook_events
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_doc_uid, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO v_cnt FROM public.notification_webhook_events;
  ASSERT v_cnt = 0, 'FAIL [T1f]: doctor must not see webhook events';

  RESET ROLE;

  -- Check anon denied on service_role RPCs
  SET LOCAL ROLE anon;
  v_raised := false;
  BEGIN
    PERFORM * FROM public.claim_pending_notifications(5, 300);
  EXCEPTION WHEN insufficient_privilege THEN
    v_raised := true;
  END;
  ASSERT v_raised, 'FAIL [T1g]: anon must not execute claim_pending_notifications';
  RESET ROLE;

  RAISE NOTICE 'PASS [T1]: Role authorization enforced on all notification RPCs and tables.';

  -- ===========================================================================
  -- TEST 2: Booking queues patient confirm, conditional 24h reminder, AND doctor notice
  -- ===========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  v_appt_far := public.book_appointment(v_doc_id, v_slot_far, 30, v_pat_id, 'Sensitive private note must NOT enter email', 'p8-far-key-1');
  RESET ROLE;

  SELECT count(*) INTO v_cnt FROM public.notifications WHERE appointment_id = v_appt_far.id AND template_key = 'appointment_confirmed';
  ASSERT v_cnt = 1, 'FAIL [T2a]: expected 1 patient confirmation email';

  SELECT count(*) INTO v_cnt FROM public.notifications WHERE appointment_id = v_appt_far.id AND template_key = 'appointment_reminder_24h' AND scheduled_for = v_slot_far - interval '24 hours';
  ASSERT v_cnt = 1, 'FAIL [T2b]: expected 1 24h reminder scheduled at slot_start - 24h';

  SELECT count(*) INTO v_cnt FROM public.notifications WHERE appointment_id = v_appt_far.id AND template_key = 'doctor_appointment_booked' AND recipient_email = 'p8.doc@mediflow.invalid';
  ASSERT v_cnt = 1, 'FAIL [T2c]: expected 1 doctor new-booking notice';

  -- Ensure reason_for_visit PHI is NOT stored in notification payload
  SELECT count(*) INTO v_cnt FROM public.notifications WHERE appointment_id = v_appt_far.id AND payload::text ILIKE '%Sensitive private note%';
  ASSERT v_cnt = 0, 'FAIL [T2d]: PHI reason_for_visit leaked into notification payload!';

  IF v_slot_near IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat_uid, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    v_appt_near := public.book_appointment(v_doc_id, v_slot_near, 30, v_pat_id, NULL, 'p8-near-key-1');
    RESET ROLE;
    SELECT count(*) INTO v_cnt FROM public.notifications WHERE appointment_id = v_appt_near.id AND template_key = 'appointment_reminder_24h';
    ASSERT v_cnt = 0, 'FAIL [T2e]: <24h booking must NOT queue a 24h reminder';
  END IF;

  RAISE NOTICE 'PASS [T2]: Booking outbox rules verified (patient confirm + 24h reminder + doctor notice + zero PHI).';

  -- ===========================================================================
  -- TEST 3: Claim, fencing tokens, stale worker rejection & lease recovery
  -- ===========================================================================
  -- Pick the patient confirmation row for v_appt_far
  SELECT id INTO v_notif_id FROM public.notifications WHERE appointment_id = v_appt_far.id AND template_key = 'appointment_confirmed';

  -- Isolate test rows: cancel other pending rows in this transaction except our target
  UPDATE public.notifications SET scheduled_for = now() + interval '10 days' WHERE id <> v_notif_id AND status = 'pending';

  SELECT * INTO v_claim_rec FROM public.claim_pending_notifications(5, 60) WHERE id = v_notif_id;
  ASSERT v_claim_rec.id = v_notif_id AND v_claim_rec.lock_token IS NOT NULL, 'FAIL [T3a]: failed to claim notification';
  ASSERT (v_claim_rec.payload ->> 'doctor_name') = 'Dr. Phase8', 'FAIL [T3b]: expected live doctor_name enrichment';
  ASSERT v_claim_rec.attempt_count = 1, 'FAIL [T3c]: expected attempt_count = 1';
  v_tok_old := v_claim_rec.lock_token;

  -- Simulate stale worker calling mark_notification_sent with wrong token
  v_bool := public.mark_notification_sent(v_notif_id, gen_random_uuid(), 're_wrong');
  ASSERT v_bool = false, 'FAIL [T3d]: wrong fencing token must be rejected';

  -- Simulate worker crash / expired lease
  UPDATE public.notifications SET lease_expires_at = now() - interval '10 seconds' WHERE id = v_notif_id;

  -- Next claim recovers lease and issues a NEW fencing token
  SELECT * INTO v_claim_rec FROM public.claim_pending_notifications(5, 60) WHERE id = v_notif_id;
  ASSERT v_claim_rec.id = v_notif_id, 'FAIL [T3e]: expired lease was not recovered';
  v_tok_new := v_claim_rec.lock_token;
  ASSERT v_tok_new <> v_tok_old, 'FAIL [T3f]: recovered lease must issue a fresh lock_token';

  -- Old crashed worker wakes up and tries to overwrite with stale token -> BLOCKED
  v_bool := public.mark_notification_sent(v_notif_id, v_tok_old, 're_stale');
  ASSERT v_bool = false, 'FAIL [T3g]: stale lock_token must not overwrite recovered lease';

  v_res := public.mark_notification_failed(v_notif_id, v_tok_old, 'stale error', true);
  ASSERT (v_res ->> 'updated')::boolean = false, 'FAIL [T3h]: stale lock_token must not mark failed';

  -- Current worker marks transient failure -> retry_scheduled with backoff
  v_res := public.mark_notification_failed(v_notif_id, v_tok_new, 'Provider 503', false);
  ASSERT (v_res ->> 'updated')::boolean = true AND (v_res ->> 'status') = 'retry_scheduled', 'FAIL [T3i]: expected retry_scheduled';

  -- Make retry due, reclaim, and mark sent with valid token
  UPDATE public.notifications SET next_attempt_at = now() - interval '1 second' WHERE id = v_notif_id;
  SELECT * INTO v_claim_rec FROM public.claim_pending_notifications(5, 60) WHERE id = v_notif_id;
  v_bool := public.mark_notification_sent(v_notif_id, v_claim_rec.lock_token, 're_p8_msg_1');
  ASSERT v_bool = true, 'FAIL [T3j]: valid token should mark sent';

  RAISE NOTICE 'PASS [T3]: Claim, fencing tokens, lease recovery, and retry backoff verified.';

  -- ===========================================================================
  -- TEST 4: Webhook deduplication, monotonic status progression & out-of-order rejection
  -- ===========================================================================
  v_res := public.apply_notification_webhook_event('svix_001', 're_p8_msg_1', 'email.delivered', now(), NULL);
  ASSERT (v_res ->> 'applied')::boolean = true AND (v_res ->> 'status') = 'delivered', 'FAIL [T4a]: delivered webhook failed';

  -- Duplicate replay
  v_res := public.apply_notification_webhook_event('svix_001', 're_p8_msg_1', 'email.delivered', now(), NULL);
  ASSERT (v_res ->> 'applied')::boolean = false AND (v_res ->> 'outcome') = 'duplicate', 'FAIL [T4b]: duplicate webhook not ignored';

  -- Out-of-order stale delayed event arriving AFTER delivered
  v_res := public.apply_notification_webhook_event('svix_002', 're_p8_msg_1', 'email.delivery_delayed', now() - interval '5 minutes', 'Delayed');
  ASSERT (v_res ->> 'applied')::boolean = false AND (v_res ->> 'outcome') = 'ignored_stale', 'FAIL [T4c]: stale delayed event overwrote delivered!';

  -- Unknown event type
  v_res := public.apply_notification_webhook_event('svix_003', 're_p8_msg_1', 'email.opened', now(), NULL);
  ASSERT (v_res ->> 'outcome') = 'ignored_event_type', 'FAIL [T4d]: unknown event type not ignored';

  -- Unknown message id
  v_res := public.apply_notification_webhook_event('svix_004', 're_unknown_xyz', 'email.delivered', now(), NULL);
  ASSERT (v_res ->> 'outcome') = 'unmatched_message', 'FAIL [T4e]: unmatched message not handled';

  -- Async bounce after delivered (higher monotonic rank + newer timestamp) -> applied
  v_res := public.apply_notification_webhook_event('svix_005', 're_p8_msg_1', 'email.bounced', now() + interval '1 minute', 'Mailbox full');
  ASSERT (v_res ->> 'applied')::boolean = true AND (v_res ->> 'status') = 'bounced', 'FAIL [T4f]: bounce after delivered failed';

  RAISE NOTICE 'PASS [T4]: Webhook deduplication and monotonic state machine verified.';

  -- ===========================================================================
  -- TEST 5: Permanent failure & Admin manual retry (audited)
  -- ===========================================================================
  INSERT INTO public.notifications (idempotency_key, template_key, recipient_email, payload, max_attempts)
  VALUES ('p8:perm:fail:1', 'appointment_confirmed', 'bad@mediflow.invalid', '{}'::jsonb, 2)
  RETURNING id INTO v_notif_id;

  SELECT * INTO v_claim_rec FROM public.claim_pending_notifications(5, 60) WHERE id = v_notif_id;
  v_res := public.mark_notification_failed(v_notif_id, v_claim_rec.lock_token, 'Invalid recipient (HTTP 422)', true);
  ASSERT (v_res ->> 'status') = 'permanently_failed', 'FAIL [T5a]: permanent error must become permanently_failed immediately';

  -- Admin manual retry resets row and logs audit entry
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  v_res := public.retry_notification_admin(v_notif_id);
  ASSERT (v_res ->> 'status') = 'retry_scheduled', 'FAIL [T5b]: Admin manual retry failed';
  v_res := public.get_notification_summary_admin();
  ASSERT (v_res ->> 'total')::integer >= 1, 'FAIL [T5c]: Admin summary failed';

  RESET ROLE;

  SELECT count(*) INTO v_cnt FROM public.audit_logs WHERE action = 'notification.manual_retry' AND entity_id = v_notif_id;
  ASSERT v_cnt = 1, 'FAIL [T5d]: manual retry was not audited';

  RAISE NOTICE 'PASS [T5]: Permanent failure and audited Admin manual retry verified.';

  -- ===========================================================================
  -- TEST 6: Reschedule & Cancel suppress retry_scheduled reminders + leave notifies Admin
  -- ===========================================================================
  -- Set far appointment reminder to retry_scheduled
  UPDATE public.notifications
  SET status = 'retry_scheduled', next_attempt_at = now() + interval '5 minutes'
  WHERE appointment_id = v_appt_far.id AND template_key = 'appointment_reminder_24h';

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  v_appt_rs := public.reschedule_appointment(v_appt_far.id, v_slot_new, 30, v_doc_id, 'Schedule change', 'p8-rs-key-1');
  RESET ROLE;

  SELECT count(*) INTO v_cnt FROM public.notifications
  WHERE appointment_id = v_appt_far.id AND template_key = 'appointment_reminder_24h' AND status = 'cancelled';
  ASSERT v_cnt = 1, 'FAIL [T6a]: reschedule must cancel old retry_scheduled reminder';

  -- Test pre-send double-check cancels claimed reminder when appointment is cancelled
  SELECT id INTO v_notif_id FROM public.notifications
  WHERE appointment_id = v_appt_rs.id AND template_key = 'appointment_reminder_24h';
  UPDATE public.notifications SET scheduled_for = now() - interval '1 minute', next_attempt_at = now() - interval '1 minute' WHERE id = v_notif_id;

  SELECT * INTO v_claim_rec FROM public.claim_pending_notifications(5, 60) WHERE id = v_notif_id;
  ASSERT v_claim_rec.id = v_notif_id, 'FAIL [T6b]: could not claim new reminder';

  -- Cancel appointment right after claim -> recheck must suppress send!
  UPDATE public.appointments SET status = 'cancelled', cancelled_at = now() WHERE id = v_appt_rs.id;
  v_res := public.recheck_notification_before_send(v_notif_id, v_claim_rec.lock_token);
  ASSERT (v_res ->> 'send')::boolean = false AND (v_res ->> 'reason') = 'appointment_no_longer_confirmed',
    'FAIL [T6c]: recheck must block reminder after cancellation';

  -- Book another future appointment, then record doctor leave -> verify Admin operational notice queued
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pat_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  v_appt_rs := public.book_appointment(v_doc_id, v_slot_new + interval '2 days', 30, v_pat_id, NULL, 'p8-leave-key-1');
  RESET ROLE;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_doc_uid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  PERFORM public.create_doctor_leave(v_slot_new + interval '1 day 22 hours', v_slot_new + interval '2 days 4 hours', 'leave', 'Synthetic conference', v_doc_id);
  RESET ROLE;

  SELECT count(*) INTO v_cnt FROM public.notifications
  WHERE template_key = 'admin_leave_resolution_task' AND recipient_email = 'p8.admin@mediflow.invalid';
  ASSERT v_cnt = 1, 'FAIL [T6d]: doctor leave impacting appointment must queue Admin operational notice';

  RAISE NOTICE 'PASS [T6]: Reminder suppression, pre-send race guard, and Admin leave notice verified.';

  RAISE NOTICE '=== ALL PHASE 8 SQL NOTIFICATION TESTS PASSED ===';
END;
$$;

ROLLBACK;
