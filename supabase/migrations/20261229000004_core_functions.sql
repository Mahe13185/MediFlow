-- MediFlow Phase 3 — Migration 000004
-- Hardened SECURITY DEFINER core transactional RPCs (ADR-02, ADR-05, ADR-09, ADR-10, ADR-13, C-01..C-05).
-- Every mutating RPC enforces global lock order: doctors (id ASC) -> appointments (id ASC) -> notifications.
-- All functions declare SET search_path = '' and fully schema-qualify all references.

-- 1. get_available_slots (public read, zero PII, enforces hospital hours/grid/buffer/lead/horizon)
CREATE OR REPLACE FUNCTION public.get_available_slots(
  p_doctor_id uuid,
  p_from_date date,
  p_to_date date,
  p_duration_minutes integer
)
RETURNS TABLE (slot_start timestamptz, slot_end timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_hs public.hospital_settings%ROWTYPE;
  v_doc public.doctors%ROWTYPE;
  v_day date;
  v_dow smallint;
  v_sched RECORD;
  v_win_start timestamptz;
  v_win_end timestamptz;
  v_cursor timestamptz;
  v_candidate_end timestamptz;
  v_candidate_blocked tstzrange;
  v_min_start timestamptz;
  v_max_end timestamptz;
BEGIN
  IF p_from_date IS NULL OR p_to_date IS NULL OR p_to_date < p_from_date THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Invalid date range.' USING ERRCODE = '22023';
  END IF;
  IF (p_to_date - p_from_date) > 90 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Maximum query window is 90 days.' USING ERRCODE = '22023';
  END IF;
  IF p_duration_minutes NOT IN (15, 30, 60) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Unsupported appointment duration.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_hs FROM public.hospital_settings WHERE id = 1;
  SELECT * INTO v_doc FROM public.doctors WHERE id = p_doctor_id;

  IF NOT FOUND OR v_doc.status <> 'active' OR NOT v_doc.accepts_bookings THEN
    RETURN;
  END IF;

  IF NOT (p_duration_minutes = ANY(v_doc.offered_durations_minutes)) THEN
    RETURN;
  END IF;

  v_min_start := pg_catalog.now() + pg_catalog.make_interval(mins => v_hs.min_booking_lead_minutes);
  v_max_end := pg_catalog.now() + pg_catalog.make_interval(days => v_hs.max_booking_horizon_days);

  FOR v_day IN SELECT pg_catalog.generate_series(p_from_date, p_to_date, interval '1 day')::date LOOP
    v_dow := EXTRACT(DOW FROM v_day)::smallint;

    -- Respect central hospital open days (default Mon–Sat; Sunday closed)
    IF NOT (v_dow = ANY(v_hs.open_days_of_week)) THEN
      CONTINUE;
    END IF;

    FOR v_sched IN
      SELECT ds.start_time, ds.end_time
      FROM public.doctor_schedules AS ds
      WHERE ds.doctor_id = p_doctor_id
        AND ds.is_active = true
        AND ds.day_of_week = v_dow
        AND ds.effective_from <= v_day
        AND (ds.effective_until IS NULL OR ds.effective_until >= v_day)
      ORDER BY ds.start_time
    LOOP
      v_win_start := (v_day::text || ' ' || GREATEST(v_sched.start_time, v_hs.operating_start_time)::text)::timestamp AT TIME ZONE v_hs.timezone;
      v_win_end := (v_day::text || ' ' || LEAST(v_sched.end_time, v_hs.operating_end_time)::text)::timestamp AT TIME ZONE v_hs.timezone;

      v_cursor := v_win_start;
      WHILE v_cursor + pg_catalog.make_interval(mins => p_duration_minutes) <= v_win_end LOOP
        v_candidate_end := v_cursor + pg_catalog.make_interval(mins => p_duration_minutes);
        v_candidate_blocked := pg_catalog.tstzrange(
          v_cursor,
          v_candidate_end + pg_catalog.make_interval(mins => v_doc.buffer_minutes),
          '[)'
        );

        IF v_cursor >= v_min_start
           AND v_cursor <= v_max_end
           AND NOT EXISTS (
             SELECT 1
             FROM public.doctor_unavailability AS du
             WHERE du.cancelled_at IS NULL
               AND (du.doctor_id = p_doctor_id OR du.doctor_id IS NULL)
               AND pg_catalog.tstzrange(du.starts_at, du.ends_at, '[)') && pg_catalog.tstzrange(v_cursor, v_candidate_end, '[)')
           )
           AND NOT EXISTS (
             SELECT 1
             FROM public.appointments AS a
             WHERE a.doctor_id = p_doctor_id
               AND a.status IN ('confirmed', 'checked_in', 'in_consultation')
               AND a.blocked_range && v_candidate_blocked
           ) THEN
          slot_start := v_cursor;
          slot_end := v_candidate_end;
          RETURN NEXT;
        END IF;

        v_cursor := v_cursor + pg_catalog.make_interval(mins => v_hs.slot_grid_minutes);
      END LOOP;
    END LOOP;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.get_available_slots(uuid, date, date, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_available_slots(uuid, date, date, integer) TO anon, authenticated;

-- 2. book_appointment (atomic slot reservation, auto-CONFIRMED, transactional outbox)
CREATE OR REPLACE FUNCTION public.book_appointment(
  p_doctor_id uuid,
  p_slot_start timestamptz,
  p_duration_minutes integer,
  p_patient_id uuid,
  p_reason_for_visit text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := private.current_user_role();
  v_hs public.hospital_settings%ROWTYPE;
  v_doc public.doctors%ROWTYPE;
  v_pat public.patients%ROWTYPE;
  v_existing public.appointments%ROWTYPE;
  v_appt public.appointments%ROWTYPE;
  v_slot_end timestamptz;
  v_local_date date;
  v_local_start time;
  v_local_end time;
  v_dow smallint;
  v_fingerprint text;
  v_email_confirmed timestamptz;
  v_source text;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  IF v_role = 'patient' THEN
    SELECT u.email_confirmed_at INTO v_email_confirmed FROM auth.users AS u WHERE u.id = v_uid;
    IF v_email_confirmed IS NULL THEN
      RAISE EXCEPTION 'EMAIL_NOT_VERIFIED: Verify email before booking.' USING ERRCODE = '42501';
    END IF;
    IF NOT private.can_access_patient(p_patient_id, 'book') THEN
      RAISE EXCEPTION 'FORBIDDEN: Not authorized to book for this patient.' USING ERRCODE = '42501';
    END IF;
    v_source := 'patient_portal';
  ELSIF v_role IN ('receptionist', 'admin') THEN
    v_source := CASE WHEN v_role = 'admin' THEN 'admin' ELSE 'helpdesk' END;
  ELSE
    RAISE EXCEPTION 'FORBIDDEN: Role cannot book appointments.' USING ERRCODE = '42501';
  END IF;

  -- Global lock hierarchy step 1: lock doctor row FOR UPDATE
  SELECT * INTO v_doc FROM public.doctors WHERE id = p_doctor_id FOR UPDATE;
  IF NOT FOUND OR v_doc.status <> 'active' OR NOT v_doc.accepts_bookings THEN
    RAISE EXCEPTION 'DOCTOR_UNAVAILABLE: Doctor is not accepting bookings.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_hs FROM public.hospital_settings WHERE id = 1;
  SELECT * INTO v_pat FROM public.patients WHERE id = p_patient_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Active patient record not found.' USING ERRCODE = 'P0002';
  END IF;

  v_fingerprint := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        p_doctor_id::text || '|' || p_patient_id::text || '|' || p_slot_start::text || '|' || p_duration_minutes::text,
        'UTF8'
      )
    ),
    'hex'
  );

  -- Scoped idempotency replay check (ADR-13)
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.appointments
    WHERE booked_by = v_uid
      AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      IF v_existing.request_fingerprint IS DISTINCT FROM v_fingerprint THEN
        RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Key reused with different parameters.' USING ERRCODE = '23505';
      END IF;
      RETURN v_existing;
    END IF;
  END IF;

  IF NOT (p_duration_minutes = ANY(v_doc.offered_durations_minutes)) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Selected duration is not offered by this doctor.' USING ERRCODE = '22023';
  END IF;

  v_slot_end := p_slot_start + pg_catalog.make_interval(mins => p_duration_minutes);

  IF p_slot_start < pg_catalog.now() + pg_catalog.make_interval(mins => v_hs.min_booking_lead_minutes) THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Slot violates minimum advance booking lead time.' USING ERRCODE = 'P0001';
  END IF;

  IF p_slot_start > pg_catalog.now() + pg_catalog.make_interval(days => v_hs.max_booking_horizon_days) THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Slot exceeds maximum advance booking window.' USING ERRCODE = 'P0001';
  END IF;

  v_local_date := (p_slot_start AT TIME ZONE v_hs.timezone)::date;
  v_local_start := (p_slot_start AT TIME ZONE v_hs.timezone)::time;
  v_local_end := (v_slot_end AT TIME ZONE v_hs.timezone)::time;
  v_dow := EXTRACT(DOW FROM v_local_date)::smallint;

  IF NOT (v_dow = ANY(v_hs.open_days_of_week))
     OR v_local_start < v_hs.operating_start_time
     OR v_local_end > v_hs.operating_end_time
     OR ((v_slot_end AT TIME ZONE v_hs.timezone)::date <> v_local_date) THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Slot is outside hospital operating hours.' USING ERRCODE = 'P0001';
  END IF;

  -- Ensure slot starts on configured grid relative to operating start
  IF (EXTRACT(EPOCH FROM (v_local_start - v_hs.operating_start_time))::integer % (v_hs.slot_grid_minutes * 60)) <> 0 THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Slot is not aligned to the appointment grid.' USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.doctor_schedules AS ds
    WHERE ds.doctor_id = p_doctor_id
      AND ds.is_active = true
      AND ds.day_of_week = v_dow
      AND ds.effective_from <= v_local_date
      AND (ds.effective_until IS NULL OR ds.effective_until >= v_local_date)
      AND ds.start_time <= v_local_start
      AND ds.end_time >= v_local_end
  ) THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Slot is outside doctor schedule.' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.doctor_unavailability AS du
    WHERE du.cancelled_at IS NULL
      AND (du.doctor_id = p_doctor_id OR du.doctor_id IS NULL)
      AND pg_catalog.tstzrange(du.starts_at, du.ends_at, '[)') && pg_catalog.tstzrange(p_slot_start, v_slot_end, '[)')
  ) THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Doctor or hospital is unavailable.' USING ERRCODE = 'P0001';
  END IF;

  -- Insert automatically confirmed appointment; GiST exclusion constraints guard doctor + patient overlaps
  INSERT INTO public.appointments (
    patient_id,
    doctor_id,
    department_id,
    slot_start,
    slot_end,
    duration_minutes,
    buffer_minutes_snapshot,
    blocked_range,
    status,
    booking_source,
    reason_for_visit,
    booked_by,
    idempotency_key,
    request_fingerprint
  )
  VALUES (
    p_patient_id,
    p_doctor_id,
    v_doc.department_id,
    p_slot_start,
    v_slot_end,
    p_duration_minutes,
    v_doc.buffer_minutes,
    pg_catalog.tstzrange(p_slot_start, v_slot_end + pg_catalog.make_interval(mins => v_doc.buffer_minutes), '[)'),
    'confirmed',
    v_source,
    p_reason_for_visit,
    v_uid,
    p_idempotency_key,
    v_fingerprint
  )
  RETURNING * INTO v_appt;

  -- Root appointment points to itself for uniform chain-wide reschedule tracking
  UPDATE public.appointments SET original_appointment_id = v_appt.id WHERE id = v_appt.id;
  v_appt.original_appointment_id := v_appt.id;

  INSERT INTO public.appointment_events (appointment_id, event_type, to_status, actor_id, actor_role)
  VALUES (v_appt.id, 'confirmed', 'confirmed', v_uid, v_role);

  -- Transactional outbox: confirmation + conditional 24h reminder ONLY when patient has email
  IF v_pat.email IS NOT NULL THEN
    INSERT INTO public.notifications (
      idempotency_key, template_key, recipient_email, patient_id, appointment_id, payload, scheduled_for
    )
    VALUES (
      'appt:' || v_appt.id::text || ':confirmed',
      'appointment_confirmed',
      v_pat.email,
      v_pat.id,
      v_appt.id,
      pg_catalog.jsonb_build_object(
        'appointment_code', v_appt.appointment_code,
        'slot_start', v_appt.slot_start,
        'duration_minutes', v_appt.duration_minutes
      ),
      pg_catalog.now()
    );

    IF v_appt.slot_start > pg_catalog.now() + interval '24 hours' THEN
      INSERT INTO public.notifications (
        idempotency_key, template_key, recipient_email, patient_id, appointment_id, payload, scheduled_for
      )
      VALUES (
        'appt:' || v_appt.id::text || ':reminder_24h',
        'appointment_reminder_24h',
        v_pat.email,
        v_pat.id,
        v_appt.id,
        pg_catalog.jsonb_build_object(
          'appointment_code', v_appt.appointment_code,
          'slot_start', v_appt.slot_start,
          'duration_minutes', v_appt.duration_minutes
        ),
        v_appt.slot_start - interval '24 hours'
      );
    END IF;
  END IF;

  PERFORM private.write_audit_log(
    v_uid, v_role, 'appointment.booked', 'appointment', v_appt.id, v_pat.id,
    'Booked and auto-confirmed appointment ' || v_appt.appointment_code,
    pg_catalog.jsonb_build_object('doctor_id', p_doctor_id, 'slot_start', p_slot_start, 'duration_minutes', p_duration_minutes)
  );

  RETURN v_appt;
END;
$$;

REVOKE ALL ON FUNCTION public.book_appointment(uuid, timestamptz, integer, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.book_appointment(uuid, timestamptz, integer, uuid, text, text) TO authenticated;

-- 3. cancel_appointment (frees slot, suppresses reminders, emails BOTH patient & doctor)
CREATE OR REPLACE FUNCTION public.cancel_appointment(
  p_appointment_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := private.current_user_role();
  v_hs public.hospital_settings%ROWTYPE;
  v_old_doc_id uuid;
  v_appt public.appointments%ROWTYPE;
  v_pat public.patients%ROWTYPE;
  v_doc_email text;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT doctor_id INTO v_old_doc_id FROM public.appointments WHERE id = p_appointment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Appointment not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Global lock hierarchy: doctor -> appointment -> notifications
  PERFORM 1 FROM public.doctors WHERE id = v_old_doc_id FOR UPDATE;
  SELECT * INTO v_appt FROM public.appointments WHERE id = p_appointment_id FOR UPDATE;
  SELECT * INTO v_hs FROM public.hospital_settings WHERE id = 1;
  SELECT * INTO v_pat FROM public.patients WHERE id = v_appt.patient_id;

  IF v_role = 'patient' THEN
    IF NOT private.can_access_patient(v_appt.patient_id, 'book') THEN
      RAISE EXCEPTION 'FORBIDDEN: Not authorized to cancel this appointment.' USING ERRCODE = '42501';
    END IF;
    IF v_appt.status <> 'confirmed' THEN
      RAISE EXCEPTION 'INVALID_STATE_TRANSITION: Appointment cannot be cancelled in current state.' USING ERRCODE = 'P0001';
    END IF;
    IF NOT v_appt.requires_reassignment
       AND v_appt.slot_start < pg_catalog.now() + pg_catalog.make_interval(hours => v_hs.patient_change_cutoff_hours) THEN
      RAISE EXCEPTION 'CUTOFF_PASSED: Within 6-hour cutoff; contact Help Desk.' USING ERRCODE = 'P0001';
    END IF;
  ELSIF v_role IN ('receptionist', 'admin') THEN
    IF v_appt.status NOT IN ('confirmed', 'checked_in') THEN
      RAISE EXCEPTION 'INVALID_STATE_TRANSITION: Cannot cancel appointment in current state.' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    RAISE EXCEPTION 'FORBIDDEN: Role cannot cancel appointments directly.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.appointments
  SET
    status = 'cancelled',
    cancelled_at = pg_catalog.now(),
    cancelled_by = v_uid,
    cancelled_by_role = v_role,
    cancellation_reason = p_reason,
    reassignment_resolved_at = CASE WHEN requires_reassignment THEN pg_catalog.now() ELSE reassignment_resolved_at END
  WHERE id = v_appt.id
  RETURNING * INTO v_appt;

  -- Suppress pending reminders inside the same transaction
  UPDATE public.notifications
  SET status = 'cancelled'
  WHERE appointment_id = v_appt.id
    AND status = 'pending'
    AND template_key LIKE '%reminder%';

  INSERT INTO public.appointment_events (appointment_id, event_type, from_status, to_status, actor_id, actor_role, reason)
  VALUES (v_appt.id, 'cancelled', 'confirmed', 'cancelled', v_uid, v_role, p_reason);

  -- Notify BOTH relevant parties (patient AND doctor when email exists)
  IF v_pat.email IS NOT NULL THEN
    INSERT INTO public.notifications (
      idempotency_key, template_key, recipient_email, patient_id, appointment_id, payload
    )
    VALUES (
      'appt:' || v_appt.id::text || ':cancelled:patient',
      'appointment_cancelled',
      v_pat.email,
      v_pat.id,
      v_appt.id,
      pg_catalog.jsonb_build_object('appointment_code', v_appt.appointment_code, 'slot_start', v_appt.slot_start)
    );
  END IF;

  SELECT p.email INTO v_doc_email
  FROM public.doctors AS d
  JOIN public.profiles AS p ON p.id = d.profile_id
  WHERE d.id = v_appt.doctor_id;

  IF v_doc_email IS NOT NULL THEN
    INSERT INTO public.notifications (
      idempotency_key, template_key, recipient_email, patient_id, appointment_id, payload
    )
    VALUES (
      'appt:' || v_appt.id::text || ':cancelled:doctor',
      'appointment_cancelled',
      v_doc_email,
      v_pat.id,
      v_appt.id,
      pg_catalog.jsonb_build_object('appointment_code', v_appt.appointment_code, 'slot_start', v_appt.slot_start, 'recipient_role', 'doctor')
    );
  END IF;

  PERFORM private.write_audit_log(
    v_uid, v_role, 'appointment.cancelled', 'appointment', v_appt.id, v_pat.id,
    'Cancelled appointment ' || v_appt.appointment_code
  );

  RETURN v_appt;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_appointment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_appointment(uuid, text) TO authenticated;

-- 4. update_doctor_schedule (C-05: blocks conflicting edits while confirmed appointments exist)
CREATE OR REPLACE FUNCTION public.update_doctor_schedule(
  p_schedule_id uuid,
  p_new_start_time time,
  p_new_end_time time,
  p_is_active boolean DEFAULT true
)
RETURNS public.doctor_schedules
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := private.current_user_role();
  v_hs public.hospital_settings%ROWTYPE;
  v_sched public.doctor_schedules%ROWTYPE;
  v_conflict_count integer;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_sched FROM public.doctor_schedules WHERE id = p_schedule_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Schedule window not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (private.is_admin() OR v_sched.doctor_id = private.current_doctor_id()) THEN
    RAISE EXCEPTION 'FORBIDDEN: Not authorized to modify this schedule.' USING ERRCODE = '42501';
  END IF;

  -- Global lock hierarchy: lock doctor row first to serialize against concurrent bookings
  PERFORM 1 FROM public.doctors WHERE id = v_sched.doctor_id FOR UPDATE;
  SELECT * INTO v_hs FROM public.hospital_settings WHERE id = 1;

  IF p_is_active AND (
    p_new_end_time <= p_new_start_time
    OR p_new_start_time < v_hs.operating_start_time
    OR p_new_end_time > v_hs.operating_end_time
  ) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Schedule must remain within central hospital operating hours.'
      USING ERRCODE = '22023';
  END IF;

  -- Count future confirmed/active appointments that would fall outside the proposed schedule
  SELECT pg_catalog.count(*)::integer INTO v_conflict_count
  FROM public.appointments AS a
  WHERE a.doctor_id = v_sched.doctor_id
    AND a.status IN ('confirmed', 'checked_in', 'in_consultation')
    AND a.slot_start >= pg_catalog.now()
    AND EXTRACT(DOW FROM (a.slot_start AT TIME ZONE v_hs.timezone))::smallint = v_sched.day_of_week
    AND (a.slot_start AT TIME ZONE v_hs.timezone)::date >= v_sched.effective_from
    AND (v_sched.effective_until IS NULL OR (a.slot_start AT TIME ZONE v_hs.timezone)::date <= v_sched.effective_until)
    AND (
      NOT p_is_active
      OR (a.slot_start AT TIME ZONE v_hs.timezone)::time < p_new_start_time
      OR (a.slot_end AT TIME ZONE v_hs.timezone)::time > p_new_end_time
    );

  IF v_conflict_count > 0 THEN
    RAISE EXCEPTION 'SCHEDULE_CONFLICT: % existing confirmed appointment(s) conflict with this change; resolve them first.',
      v_conflict_count
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.doctor_schedules
  SET
    start_time = p_new_start_time,
    end_time = p_new_end_time,
    is_active = p_is_active
  WHERE id = p_schedule_id
  RETURNING * INTO v_sched;

  PERFORM private.write_audit_log(
    v_uid, v_role, 'doctor.schedule_updated', 'doctor_schedule', v_sched.id, NULL,
    'Updated schedule window for doctor ' || v_sched.doctor_id::text
  );

  RETURN v_sched;
END;
$$;

REVOKE ALL ON FUNCTION public.update_doctor_schedule(uuid, time, time, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_doctor_schedule(uuid, time, time, boolean) TO authenticated;

-- 5. transition_appointment_status (Help Desk check-in; Doctor consult/complete/no-show; Admin allowed)
CREATE OR REPLACE FUNCTION public.transition_appointment_status(
  p_appointment_id uuid,
  p_new_status text,
  p_reason text DEFAULT NULL
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := private.current_user_role();
  v_old_doc_id uuid;
  v_appt public.appointments%ROWTYPE;
  v_old_status text;
  v_allowed boolean := false;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT doctor_id INTO v_old_doc_id FROM public.appointments WHERE id = p_appointment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Appointment not found.' USING ERRCODE = 'P0002';
  END IF;

  PERFORM 1 FROM public.doctors WHERE id = v_old_doc_id FOR UPDATE;
  SELECT * INTO v_appt FROM public.appointments WHERE id = p_appointment_id FOR UPDATE;
  v_old_status := v_appt.status;

  IF v_role = 'receptionist' THEN
    v_allowed := (v_old_status = 'confirmed' AND p_new_status = 'checked_in');
  ELSIF v_role = 'doctor' AND v_appt.doctor_id = private.current_doctor_id() THEN
    v_allowed := (
      (v_old_status = 'checked_in' AND p_new_status IN ('in_consultation', 'completed', 'no_show'))
      OR (v_old_status = 'in_consultation' AND p_new_status = 'completed')
      OR (v_old_status = 'confirmed' AND p_new_status IN ('in_consultation', 'completed', 'no_show'))
    );
  ELSIF v_role = 'admin' THEN
    v_allowed := (
      (v_old_status = 'confirmed' AND p_new_status IN ('checked_in', 'in_consultation', 'completed', 'no_show'))
      OR (v_old_status = 'checked_in' AND p_new_status IN ('in_consultation', 'completed', 'no_show'))
      OR (v_old_status = 'in_consultation' AND p_new_status = 'completed')
    );
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'INVALID_STATE_TRANSITION: Role % cannot transition % -> %.', v_role, v_old_status, p_new_status
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.appointments SET status = p_new_status WHERE id = v_appt.id RETURNING * INTO v_appt;

  INSERT INTO public.appointment_events (appointment_id, event_type, from_status, to_status, actor_id, actor_role, reason)
  VALUES (v_appt.id, p_new_status, v_old_status, p_new_status, v_uid, v_role, p_reason);

  PERFORM private.write_audit_log(
    v_uid, v_role, 'appointment.status_changed', 'appointment', v_appt.id, v_appt.patient_id,
    'Transitioned ' || v_appt.appointment_code || ' from ' || v_old_status || ' to ' || p_new_status
  );

  RETURN v_appt;
END;
$$;

REVOKE ALL ON FUNCTION public.transition_appointment_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transition_appointment_status(uuid, text, text) TO authenticated;
