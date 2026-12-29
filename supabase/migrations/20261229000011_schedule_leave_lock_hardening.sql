-- MediFlow Phase 6 Milestone 2 — Focused Security & Concurrency Hardening
-- Forward-only migration fixing lock-ordering & overlap invariants discovered during audit:
--   1. Adds DB-level GiST exclusion constraints on public.doctor_unavailability
--      for both per-doctor leaves and hospital-wide holidays (defense-in-depth).
--   2. Re-locks doctor_schedules row FOR UPDATE inside update_doctor_schedule()
--      and validates minimum offered appointment duration.
--   3. Fixes lock ordering in cancel_doctor_leave(): locks public.doctors FOR UPDATE
--      before locking public.doctor_unavailability FOR UPDATE.
--   4. Fixes lock ordering in create_doctor_leave() for hospital-wide holidays
--      (advisory lock + locks doctors in id ASC order before locking appointments).
--   5. Adds explicit defense-in-depth unique partial index on resolution_tasks preventing
--      duplicate active tasks for the same appointment.

-- 1. GiST exclusion constraints on doctor_unavailability (prevents overlap even via direct SQL)
ALTER TABLE public.doctor_unavailability
  DROP CONSTRAINT IF EXISTS no_overlapping_doctor_unavailability,
  ADD CONSTRAINT no_overlapping_doctor_unavailability EXCLUDE USING gist (
    doctor_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  ) WHERE (cancelled_at IS NULL AND doctor_id IS NOT NULL);

ALTER TABLE public.doctor_unavailability
  DROP CONSTRAINT IF EXISTS no_overlapping_hospital_holidays,
  ADD CONSTRAINT no_overlapping_hospital_holidays EXCLUDE USING gist (
    tstzrange(starts_at, ends_at, '[)') WITH &&
  ) WHERE (cancelled_at IS NULL AND doctor_id IS NULL);

-- 2. Prevent duplicate open/pending resolution tasks per appointment at DB level
CREATE UNIQUE INDEX IF NOT EXISTS resolution_tasks_active_appt_uidx
  ON public.resolution_tasks (appointment_id)
  WHERE status IN ('open', 'proposal_pending_patient', 'rejected_needs_manual_assist');

-- 3. Harden update_doctor_schedule (re-read FOR UPDATE + minimum duration check)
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
  v_doc_id uuid;
  v_sched public.doctor_schedules%ROWTYPE;
  v_conflict_count integer;
  v_min_dur integer;
  v_window_mins integer;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT ds.doctor_id INTO v_doc_id FROM public.doctor_schedules AS ds WHERE ds.id = p_schedule_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Schedule window not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (private.is_admin() OR v_doc_id = private.current_doctor_id()) THEN
    RAISE EXCEPTION 'FORBIDDEN: Not authorized to modify this schedule.' USING ERRCODE = '42501';
  END IF;

  -- Strict global lock order: doctors -> doctor_schedules -> appointments
  PERFORM 1 FROM public.doctors WHERE id = v_doc_id FOR UPDATE;
  SELECT * INTO v_sched FROM public.doctor_schedules WHERE id = p_schedule_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Schedule window not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_hs FROM public.hospital_settings WHERE id = 1;

  IF p_is_active THEN
    IF NOT (v_sched.day_of_week = ANY(v_hs.open_days_of_week)) THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: Selected day is outside hospital operating days.'
        USING ERRCODE = '22023';
    END IF;
    IF p_new_end_time <= p_new_start_time
       OR p_new_start_time < v_hs.operating_start_time
       OR p_new_end_time > v_hs.operating_end_time THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: Schedule must remain within central hospital operating hours.'
        USING ERRCODE = '22023';
    END IF;
    IF (EXTRACT(EPOCH FROM (p_new_start_time - v_hs.operating_start_time))::integer % (v_hs.slot_grid_minutes * 60)) <> 0
       OR (EXTRACT(EPOCH FROM (p_new_end_time - v_hs.operating_start_time))::integer % (v_hs.slot_grid_minutes * 60)) <> 0 THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: Schedule times must align to the %-minute slot grid.',
        v_hs.slot_grid_minutes
        USING ERRCODE = '22023';
    END IF;
    SELECT pg_catalog.min(d) INTO v_min_dur
    FROM public.doctors AS doc, unnest(doc.offered_durations_minutes) AS d
    WHERE doc.id = v_sched.doctor_id;
    v_window_mins := (EXTRACT(EPOCH FROM (p_new_end_time - p_new_start_time)) / 60)::integer;
    IF v_window_mins < COALESCE(v_min_dur, 15) THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: Schedule window must be at least % minutes long.',
        COALESCE(v_min_dur, 15)
        USING ERRCODE = '22023';
    END IF;
  END IF;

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
    v_uid, v_role,
    CASE WHEN p_is_active THEN 'doctor.schedule_updated' ELSE 'doctor.schedule_removed' END,
    'doctor_schedule', v_sched.id, NULL,
    CASE WHEN p_is_active THEN 'Updated schedule window' ELSE 'Removed schedule window' END
  );

  RETURN v_sched;
EXCEPTION
  WHEN exclusion_violation THEN
    RAISE EXCEPTION 'SCHEDULE_OVERLAP: This schedule window overlaps an existing active window on the same day.'
      USING ERRCODE = '23P01';
END;
$$;

-- 4. Harden create_doctor_leave (deterministic doctor lock ordering for holidays + exclusion_violation handling)
CREATE OR REPLACE FUNCTION public.create_doctor_leave(
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_type text DEFAULT 'leave',
  p_reason text DEFAULT NULL,
  p_doctor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := private.current_user_role();
  v_type text := pg_catalog.btrim(COALESCE(p_type, 'leave'));
  v_reason text := NULLIF(pg_catalog.btrim(p_reason), '');
  v_target uuid;
  v_leave public.doctor_unavailability%ROWTYPE;
  v_appt RECORD;
  v_impacted integer := 0;
  v_trigger_type text;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  IF v_type NOT IN ('leave', 'holiday', 'blocked', 'emergency', 'break') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Invalid unavailability type.' USING ERRCODE = '22023';
  END IF;

  IF p_starts_at IS NULL OR p_ends_at IS NULL OR p_ends_at <= p_starts_at THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: End date/time must be after start date/time.' USING ERRCODE = '22023';
  END IF;

  IF v_role = 'doctor' THEN
    IF v_type = 'holiday' THEN
      RAISE EXCEPTION 'FORBIDDEN: Only Admin may declare hospital-wide holidays.' USING ERRCODE = '42501';
    END IF;
    v_target := private.current_doctor_id();
    IF p_doctor_id IS NOT NULL AND p_doctor_id <> v_target THEN
      RAISE EXCEPTION 'FORBIDDEN: Doctors may only submit leave for themselves.' USING ERRCODE = '42501';
    END IF;
  ELSIF v_role = 'admin' THEN
    v_target := CASE WHEN v_type = 'holiday' THEN NULL ELSE p_doctor_id END;
  ELSE
    RAISE EXCEPTION 'FORBIDDEN: Only doctors or Admin may create leave or holidays.' USING ERRCODE = '42501';
  END IF;

  IF v_type <> 'holiday' AND v_target IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Doctor ID is required for non-holiday unavailability.' USING ERRCODE = '22023';
  END IF;

  -- Strict global lock order: doctors (sorted by id ASC for holidays) -> unavailability -> appointments
  IF v_target IS NOT NULL THEN
    PERFORM 1 FROM public.doctors WHERE id = v_target FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Doctor not found.' USING ERRCODE = 'P0002';
    END IF;
  ELSE
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('mediflow_hospital_holidays'));
    PERFORM 1 FROM public.doctors WHERE status = 'active' ORDER BY id ASC FOR UPDATE;
  END IF;

  -- Friendly overlap check (backed by GiST exclusion constraints)
  IF EXISTS (
    SELECT 1 FROM public.doctor_unavailability AS du
    WHERE du.cancelled_at IS NULL
      AND (
        (v_target IS NULL AND du.doctor_id IS NULL)
        OR (v_target IS NOT NULL AND du.doctor_id = v_target)
      )
      AND pg_catalog.tstzrange(du.starts_at, du.ends_at, '[)') && pg_catalog.tstzrange(p_starts_at, p_ends_at, '[)')
  ) THEN
    RAISE EXCEPTION 'LEAVE_OVERLAP: An active leave or unavailability window already overlaps this period.'
      USING ERRCODE = '23P01';
  END IF;

  INSERT INTO public.doctor_unavailability (
    doctor_id, starts_at, ends_at, type, reason, created_by
  )
  VALUES (
    v_target, p_starts_at, p_ends_at, v_type, v_reason, v_uid
  )
  RETURNING * INTO v_leave;

  v_trigger_type := CASE WHEN v_type = 'holiday' THEN 'hospital_holiday' ELSE 'doctor_leave' END;

  FOR v_appt IN
    SELECT a.id, a.patient_id, a.appointment_code, a.slot_start, p.email AS patient_email
    FROM public.appointments AS a
    JOIN public.patients AS p ON p.id = a.patient_id
    WHERE (v_target IS NULL OR a.doctor_id = v_target)
      AND a.status = 'confirmed'
      AND a.slot_start < p_ends_at
      AND a.slot_end > p_starts_at
    ORDER BY a.id ASC
    FOR UPDATE OF a
  LOOP
    UPDATE public.appointments SET requires_reassignment = true WHERE id = v_appt.id;

    INSERT INTO public.appointment_events (appointment_id, event_type, actor_id, actor_role, reason)
    VALUES (v_appt.id, 'reassignment_flagged', v_uid, v_role, COALESCE(v_reason, v_trigger_type));

    INSERT INTO public.resolution_tasks (appointment_id, trigger_type, status)
    VALUES (v_appt.id, v_trigger_type, 'open')
    ON CONFLICT (appointment_id)
      WHERE status IN ('open', 'proposal_pending_patient', 'rejected_needs_manual_assist')
      DO NOTHING;

    IF v_appt.patient_email IS NOT NULL THEN
      INSERT INTO public.notifications (
        idempotency_key, channel, template_key, recipient_email, patient_id, appointment_id, payload, scheduled_for
      )
      VALUES (
        'leave:' || v_leave.id::text || ':appt:' || v_appt.id::text,
        'email',
        'doctor_leave_patient_notice',
        pg_catalog.lower(v_appt.patient_email),
        v_appt.patient_id,
        v_appt.id,
        pg_catalog.jsonb_build_object(
          'appointment_code', v_appt.appointment_code,
          'slot_start', v_appt.slot_start,
          'trigger_type', v_trigger_type,
          'message', 'Your doctor is unavailable at your scheduled appointment time. Your appointment has been preserved and hospital staff will assist you with alternatives or cancellation.'
        ),
        pg_catalog.now()
      )
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;

    v_impacted := v_impacted + 1;
  END LOOP;

  PERFORM private.write_audit_log(
    v_uid, v_role, 'doctor.leave_created', 'doctor_unavailability', v_leave.id, NULL,
    'Recorded ' || v_type || ' affecting ' || v_impacted::text || ' confirmed appointment(s).',
    pg_catalog.jsonb_build_object('doctor_id', v_target, 'type', v_type, 'impacted_count', v_impacted)
  );

  RETURN pg_catalog.jsonb_build_object(
    'leave', pg_catalog.to_jsonb(v_leave),
    'impacted_appointments_count', v_impacted
  );
EXCEPTION
  WHEN exclusion_violation THEN
    RAISE EXCEPTION 'LEAVE_OVERLAP: An active leave or unavailability window already overlaps this period.'
      USING ERRCODE = '23P01';
END;
$$;

-- 5. Fix lock ordering in cancel_doctor_leave: lock doctors -> doctor_unavailability
CREATE OR REPLACE FUNCTION public.cancel_doctor_leave(p_leave_id uuid)
RETURNS public.doctor_unavailability
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := private.current_user_role();
  v_doc_id uuid;
  v_leave public.doctor_unavailability%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT du.doctor_id INTO v_doc_id
  FROM public.doctor_unavailability AS du
  WHERE du.id = p_leave_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Leave entry not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (private.is_admin() OR (v_doc_id IS NOT NULL AND v_doc_id = private.current_doctor_id())) THEN
    RAISE EXCEPTION 'FORBIDDEN: Not authorized to cancel this leave entry.' USING ERRCODE = '42501';
  END IF;

  IF v_doc_id IS NOT NULL THEN
    PERFORM 1 FROM public.doctors WHERE id = v_doc_id FOR UPDATE;
  ELSE
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('mediflow_hospital_holidays'));
  END IF;

  SELECT * INTO v_leave FROM public.doctor_unavailability WHERE id = p_leave_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Leave entry not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_leave.cancelled_at IS NOT NULL THEN
    RETURN v_leave;
  END IF;

  UPDATE public.doctor_unavailability
  SET cancelled_at = pg_catalog.now()
  WHERE id = p_leave_id
  RETURNING * INTO v_leave;

  PERFORM private.write_audit_log(
    v_uid, v_role, 'doctor.leave_cancelled', 'doctor_unavailability', v_leave.id, NULL,
    'Cancelled unavailability entry'
  );

  RETURN v_leave;
END;
$$;
