-- MediFlow Phase 3 — Migration 000005
-- History-preserving reschedule RPC (chain-wide max 2 patient-initiated reschedules)
-- and safe doctor deactivation RPC (preserves confirmed appointments + creates Admin resolution_tasks).

-- 1. reschedule_appointment (ADR-02, ADR-05, ADR-13, C-01, C-04)
CREATE OR REPLACE FUNCTION public.reschedule_appointment(
  p_appointment_id uuid,
  p_new_slot_start timestamptz,
  p_duration_minutes integer DEFAULT NULL,
  p_new_doctor_id uuid DEFAULT NULL,
  p_reason text DEFAULT NULL,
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
  v_old_doc_id uuid;
  v_target_doc_id uuid;
  v_lock_first uuid;
  v_lock_second uuid;
  v_old public.appointments%ROWTYPE;
  v_new public.appointments%ROWTYPE;
  v_existing public.appointments%ROWTYPE;
  v_target_doc public.doctors%ROWTYPE;
  v_pat public.patients%ROWTYPE;
  v_duration integer;
  v_slot_end timestamptz;
  v_local_date date;
  v_local_start time;
  v_local_end time;
  v_dow smallint;
  v_root_id uuid;
  v_chain_count integer;
  v_is_patient_action boolean := false;
  v_fingerprint text;
  v_doc_email text;
  v_source text;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT doctor_id INTO v_old_doc_id FROM public.appointments WHERE id = p_appointment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Appointment not found.' USING ERRCODE = 'P0002';
  END IF;

  v_target_doc_id := COALESCE(p_new_doctor_id, v_old_doc_id);

  -- Global lock hierarchy: lock doctors in deterministic UUID ASC order, then appointment row
  IF v_old_doc_id <= v_target_doc_id THEN
    v_lock_first := v_old_doc_id;
    v_lock_second := v_target_doc_id;
  ELSE
    v_lock_first := v_target_doc_id;
    v_lock_second := v_old_doc_id;
  END IF;

  PERFORM 1 FROM public.doctors WHERE id = v_lock_first FOR UPDATE;
  IF v_lock_second <> v_lock_first THEN
    PERFORM 1 FROM public.doctors WHERE id = v_lock_second FOR UPDATE;
  END IF;

  SELECT * INTO v_old FROM public.appointments WHERE id = p_appointment_id FOR UPDATE;
  IF v_old.doctor_id <> v_old_doc_id THEN
    RAISE EXCEPTION 'RETRY_REQUIRED: Appointment changed concurrently; retry request.' USING ERRCODE = '40001';
  END IF;

  SELECT * INTO v_hs FROM public.hospital_settings WHERE id = 1;
  SELECT * INTO v_pat FROM public.patients WHERE id = v_old.patient_id;
  -- Target doctor MUST be active & accepting bookings (old doctor MAY be deactivated!)
  SELECT * INTO v_target_doc FROM public.doctors WHERE id = v_target_doc_id;
  IF NOT FOUND OR v_target_doc.status <> 'active' OR NOT v_target_doc.accepts_bookings THEN
    RAISE EXCEPTION 'DOCTOR_UNAVAILABLE: Target doctor is not accepting bookings.' USING ERRCODE = 'P0001';
  END IF;

  IF v_old.status <> 'confirmed' THEN
    RAISE EXCEPTION 'INVALID_STATE_TRANSITION: Only confirmed appointments can be rescheduled.' USING ERRCODE = 'P0001';
  END IF;

  v_root_id := COALESCE(v_old.original_appointment_id, v_old.id);
  v_duration := COALESCE(p_duration_minutes, v_old.duration_minutes);

  v_fingerprint := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        p_appointment_id::text || '|' || v_target_doc_id::text || '|' || p_new_slot_start::text || '|' || v_duration::text,
        'UTF8'
      )
    ),
    'hex'
  );

  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.appointments
    WHERE booked_by = v_uid AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      IF v_existing.request_fingerprint IS DISTINCT FROM v_fingerprint THEN
        RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Key reused with different parameters.' USING ERRCODE = '23505';
      END IF;
      RETURN v_existing;
    END IF;
  END IF;

  IF v_role = 'patient' THEN
    IF NOT private.can_access_patient(v_old.patient_id, 'book') THEN
      RAISE EXCEPTION 'FORBIDDEN: Not authorized to reschedule this appointment.' USING ERRCODE = '42501';
    END IF;
    IF NOT v_old.requires_reassignment THEN
      IF v_old.slot_start < pg_catalog.now() + pg_catalog.make_interval(hours => v_hs.patient_change_cutoff_hours) THEN
        RAISE EXCEPTION 'CUTOFF_PASSED: Within 6-hour cutoff; contact Help Desk.' USING ERRCODE = 'P0001';
      END IF;
      -- Enforce max patient-initiated reschedules across the ENTIRE original appointment chain
      SELECT COALESCE(pg_catalog.max(a.patient_reschedule_count), 0)::integer INTO v_chain_count
      FROM public.appointments AS a
      WHERE a.id = v_root_id OR a.original_appointment_id = v_root_id;

      IF v_chain_count >= v_hs.max_patient_reschedules THEN
        RAISE EXCEPTION 'RESCHEDULE_LIMIT_REACHED: Maximum % patient-initiated reschedules reached for this appointment chain.',
          v_hs.max_patient_reschedules
          USING ERRCODE = 'P0001';
      END IF;
      v_is_patient_action := true;
    END IF;
    v_source := 'patient_portal';
  ELSIF v_role IN ('receptionist', 'admin') THEN
    v_source := CASE WHEN v_role = 'admin' THEN 'admin' ELSE 'helpdesk' END;
  ELSE
    RAISE EXCEPTION 'FORBIDDEN: Role cannot reschedule appointments.' USING ERRCODE = '42501';
  END IF;

  IF NOT (v_duration = ANY(v_target_doc.offered_durations_minutes)) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Selected duration is not offered by target doctor.' USING ERRCODE = '22023';
  END IF;

  v_slot_end := p_new_slot_start + pg_catalog.make_interval(mins => v_duration);
  v_local_date := (p_new_slot_start AT TIME ZONE v_hs.timezone)::date;
  v_local_start := (p_new_slot_start AT TIME ZONE v_hs.timezone)::time;
  v_local_end := (v_slot_end AT TIME ZONE v_hs.timezone)::time;
  v_dow := EXTRACT(DOW FROM v_local_date)::smallint;

  IF p_new_slot_start < pg_catalog.now() + pg_catalog.make_interval(mins => v_hs.min_booking_lead_minutes)
     OR p_new_slot_start > pg_catalog.now() + pg_catalog.make_interval(days => v_hs.max_booking_horizon_days) THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Target slot violates advance booking limits.' USING ERRCODE = 'P0001';
  END IF;

  IF NOT (v_dow = ANY(v_hs.open_days_of_week))
     OR v_local_start < v_hs.operating_start_time
     OR v_local_end > v_hs.operating_end_time
     OR ((v_slot_end AT TIME ZONE v_hs.timezone)::date <> v_local_date) THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Target slot is outside hospital operating hours.' USING ERRCODE = 'P0001';
  END IF;

  IF (EXTRACT(EPOCH FROM (v_local_start - v_hs.operating_start_time))::integer % (v_hs.slot_grid_minutes * 60)) <> 0 THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Target slot is not aligned to the appointment grid.' USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.doctor_schedules AS ds
    WHERE ds.doctor_id = v_target_doc_id
      AND ds.is_active = true
      AND ds.day_of_week = v_dow
      AND ds.effective_from <= v_local_date
      AND (ds.effective_until IS NULL OR ds.effective_until >= v_local_date)
      AND ds.start_time <= v_local_start
      AND ds.end_time >= v_local_end
  ) THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Target slot is outside doctor schedule.' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.doctor_unavailability AS du
    WHERE du.cancelled_at IS NULL
      AND (du.doctor_id = v_target_doc_id OR du.doctor_id IS NULL)
      AND pg_catalog.tstzrange(du.starts_at, du.ends_at, '[)') && pg_catalog.tstzrange(p_new_slot_start, v_slot_end, '[)')
  ) THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Target doctor or hospital is unavailable.' USING ERRCODE = 'P0001';
  END IF;

  -- Mark old row 'rescheduled' FIRST so overlapping self-reschedules succeed cleanly inside the tx
  UPDATE public.appointments
  SET
    status = 'rescheduled',
    reassignment_resolved_at = CASE WHEN requires_reassignment THEN pg_catalog.now() ELSE reassignment_resolved_at END
  WHERE id = v_old.id;

  -- Insert replacement confirmed appointment preserving chain linkage & quota count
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
    original_appointment_id,
    patient_reschedule_count,
    rescheduled_from_id,
    idempotency_key,
    request_fingerprint
  )
  VALUES (
    v_old.patient_id,
    v_target_doc_id,
    v_target_doc.department_id,
    p_new_slot_start,
    v_slot_end,
    v_duration,
    v_target_doc.buffer_minutes,
    pg_catalog.tstzrange(p_new_slot_start, v_slot_end + pg_catalog.make_interval(mins => v_target_doc.buffer_minutes), '[)'),
    'confirmed',
    v_source,
    v_old.reason_for_visit,
    v_uid,
    v_root_id,
    v_old.patient_reschedule_count + CASE WHEN v_is_patient_action THEN 1 ELSE 0 END,
    v_old.id,
    p_idempotency_key,
    v_fingerprint
  )
  RETURNING * INTO v_new;

  UPDATE public.appointments SET rescheduled_to_id = v_new.id WHERE id = v_old.id;

  -- Cancel pending reminders for superseded appointment
  UPDATE public.notifications
  SET status = 'cancelled'
  WHERE appointment_id = v_old.id
    AND status = 'pending'
    AND template_key LIKE '%reminder%';

  INSERT INTO public.appointment_events (appointment_id, event_type, from_status, to_status, actor_id, actor_role, reason)
  VALUES
    (v_old.id, 'rescheduled', 'confirmed', 'rescheduled', v_uid, v_role, p_reason),
    (v_new.id, 'confirmed', NULL, 'confirmed', v_uid, v_role, p_reason);

  IF v_old.requires_reassignment THEN
    INSERT INTO public.appointment_events (appointment_id, event_type, actor_id, actor_role, reason)
    VALUES (v_old.id, 'reassignment_resolved', v_uid, v_role, p_reason);
  END IF;

  -- Notify BOTH relevant parties (patient + doctor when email exists)
  IF v_pat.email IS NOT NULL THEN
    INSERT INTO public.notifications (
      idempotency_key, template_key, recipient_email, patient_id, appointment_id, payload
    )
    VALUES (
      'appt:' || v_new.id::text || ':rescheduled:patient',
      'appointment_rescheduled',
      v_pat.email,
      v_pat.id,
      v_new.id,
      pg_catalog.jsonb_build_object('appointment_code', v_new.appointment_code, 'old_slot_start', v_old.slot_start, 'new_slot_start', v_new.slot_start)
    );

    IF v_new.slot_start > pg_catalog.now() + interval '24 hours' THEN
      INSERT INTO public.notifications (
        idempotency_key, template_key, recipient_email, patient_id, appointment_id, payload, scheduled_for
      )
      VALUES (
        'appt:' || v_new.id::text || ':reminder_24h',
        'appointment_reminder_24h',
        v_pat.email,
        v_pat.id,
        v_new.id,
        pg_catalog.jsonb_build_object('appointment_code', v_new.appointment_code, 'slot_start', v_new.slot_start),
        v_new.slot_start - interval '24 hours'
      );
    END IF;
  END IF;

  SELECT p.email INTO v_doc_email FROM public.profiles AS p WHERE p.id = v_target_doc.profile_id;
  IF v_doc_email IS NOT NULL THEN
    INSERT INTO public.notifications (
      idempotency_key, template_key, recipient_email, patient_id, appointment_id, payload
    )
    VALUES (
      'appt:' || v_new.id::text || ':rescheduled:doctor',
      'appointment_rescheduled',
      v_doc_email,
      v_pat.id,
      v_new.id,
      pg_catalog.jsonb_build_object('appointment_code', v_new.appointment_code, 'old_slot_start', v_old.slot_start, 'new_slot_start', v_new.slot_start, 'recipient_role', 'doctor')
    );
  END IF;

  PERFORM private.write_audit_log(
    v_uid, v_role, 'appointment.rescheduled', 'appointment', v_new.id, v_pat.id,
    'Rescheduled ' || v_old.appointment_code || ' to ' || v_new.appointment_code
  );

  RETURN v_new;
END;
$$;

REVOKE ALL ON FUNCTION public.reschedule_appointment(uuid, timestamptz, integer, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reschedule_appointment(uuid, timestamptz, integer, uuid, text, text) TO authenticated;

-- 2. deactivate_doctor (Admin only; preserves confirmed appointments + creates resolution_tasks)
CREATE OR REPLACE FUNCTION public.deactivate_doctor(
  p_doctor_id uuid,
  p_reason text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := private.current_user_role();
  v_appt RECORD;
  v_impacted_count integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN: Only Admin may deactivate doctors.' USING ERRCODE = '42501';
  END IF;

  -- Lock doctor row first (global lock order)
  PERFORM 1 FROM public.doctors WHERE id = p_doctor_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Doctor not found.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.doctors
  SET
    status = 'deactivated',
    accepts_bookings = false,
    deactivated_at = pg_catalog.now(),
    deactivated_by = v_uid,
    deactivation_reason = p_reason
  WHERE id = p_doctor_id;

  -- Preserve all future confirmed appointments; flag & open Admin resolution tasks
  FOR v_appt IN
    SELECT a.id, a.patient_id, a.appointment_code, a.slot_start, p.email AS patient_email
    FROM public.appointments AS a
    JOIN public.patients AS p ON p.id = a.patient_id
    WHERE a.doctor_id = p_doctor_id
      AND a.status = 'confirmed'
      AND a.slot_start >= pg_catalog.now()
    ORDER BY a.id ASC
    FOR UPDATE OF a
  LOOP
    UPDATE public.appointments
    SET requires_reassignment = true
    WHERE id = v_appt.id;

    INSERT INTO public.appointment_events (appointment_id, event_type, actor_id, actor_role, reason)
    VALUES (v_appt.id, 'reassignment_flagged', v_uid, v_role, p_reason);

    INSERT INTO public.resolution_tasks (appointment_id, trigger_type, status)
    VALUES (v_appt.id, 'doctor_deactivated', 'open');

    IF v_appt.patient_email IS NOT NULL THEN
      INSERT INTO public.notifications (
        idempotency_key, template_key, recipient_email, patient_id, appointment_id, payload
      )
      VALUES (
        'appt:' || v_appt.id::text || ':doctor_deactivated',
        'doctor_leave_patient_notice',
        v_appt.patient_email,
        v_appt.patient_id,
        v_appt.id,
        pg_catalog.jsonb_build_object('appointment_code', v_appt.appointment_code, 'slot_start', v_appt.slot_start)
      )
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;

    v_impacted_count := v_impacted_count + 1;
  END LOOP;

  PERFORM private.write_audit_log(
    v_uid, v_role, 'doctor.deactivated', 'doctor', p_doctor_id, NULL,
    'Deactivated doctor with ' || v_impacted_count::text || ' impacted future appointment(s).'
  );

  RETURN v_impacted_count;
END;
$$;

REVOKE ALL ON FUNCTION public.deactivate_doctor(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.deactivate_doctor(uuid, text) TO authenticated;
