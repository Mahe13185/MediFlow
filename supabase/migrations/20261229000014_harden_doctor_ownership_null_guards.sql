-- MediFlow Phase 7 Final Audit — Migration 000014
-- Forward-only hardening closing SQL NULL comparison edge cases discovered during
-- the full 55-function SECURITY DEFINER audit:
--   1. list_doctor_schedules: explicit FORBIDDEN when doctor-role caller lacks a doctors row
--      (previously v_target IS NULL could return all active doctors' schedule windows) + IS DISTINCT FROM.
--   2. list_doctor_leaves: explicit FORBIDDEN when doctor-role caller lacks a doctors row + IS DISTINCT FROM.
--   3. create_doctor_schedule & create_doctor_leave: explicit FORBIDDEN when doctor-role caller
--      lacks a doctors row + IS DISTINCT FROM.
--   4. respond_to_replacement_proposal: IS DISTINCT FROM ownership guard.

-- 1. Harden list_doctor_schedules
CREATE OR REPLACE FUNCTION public.list_doctor_schedules(p_doctor_id uuid DEFAULT NULL)
RETURNS TABLE (
  id uuid,
  doctor_id uuid,
  day_of_week smallint,
  start_time time,
  end_time time,
  effective_from date,
  effective_until date,
  is_active boolean,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := private.current_user_role();
  v_target uuid;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  IF v_role = 'doctor' THEN
    v_target := private.current_doctor_id();
    IF v_target IS NULL THEN
      RAISE EXCEPTION 'FORBIDDEN: Active doctor profile required.' USING ERRCODE = '42501';
    END IF;
    IF p_doctor_id IS NOT NULL AND p_doctor_id IS DISTINCT FROM v_target THEN
      RAISE EXCEPTION 'FORBIDDEN: Doctors may only view their own schedules.' USING ERRCODE = '42501';
    END IF;
  ELSIF v_role IN ('admin', 'receptionist') THEN
    v_target := p_doctor_id;
  ELSE
    RAISE EXCEPTION 'FORBIDDEN: Not authorized to manage doctor schedules.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT ds.id, ds.doctor_id, ds.day_of_week, ds.start_time, ds.end_time, ds.effective_from, ds.effective_until, ds.is_active, ds.created_at
  FROM public.doctor_schedules AS ds
  WHERE (v_target IS NULL OR ds.doctor_id = v_target)
    AND ds.is_active = true
  ORDER BY ds.doctor_id, ds.day_of_week ASC, ds.start_time ASC;
END;
$$;

-- 2. Harden list_doctor_leaves
CREATE OR REPLACE FUNCTION public.list_doctor_leaves(p_doctor_id uuid DEFAULT NULL)
RETURNS TABLE (
  id uuid,
  doctor_id uuid,
  doctor_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  type text,
  reason text,
  cancelled_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := private.current_user_role();
  v_doc_id uuid := private.current_doctor_id();
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  IF v_role = 'doctor' THEN
    IF v_doc_id IS NULL THEN
      RAISE EXCEPTION 'FORBIDDEN: Active doctor profile required.' USING ERRCODE = '42501';
    END IF;
    IF p_doctor_id IS NOT NULL AND p_doctor_id IS DISTINCT FROM v_doc_id THEN
      RAISE EXCEPTION 'FORBIDDEN: Doctors may only view their own leave records.' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
    SELECT du.id, du.doctor_id, pr.full_name, du.starts_at, du.ends_at, du.type, du.reason, du.cancelled_at, du.created_at
    FROM public.doctor_unavailability AS du
    LEFT JOIN public.doctors AS d ON d.id = du.doctor_id
    LEFT JOIN public.profiles AS pr ON pr.id = d.profile_id
    WHERE du.doctor_id = v_doc_id OR du.doctor_id IS NULL
    ORDER BY du.starts_at DESC;
  ELSIF v_role IN ('admin', 'receptionist') THEN
    RETURN QUERY
    SELECT du.id, du.doctor_id, pr.full_name, du.starts_at, du.ends_at, du.type, du.reason, du.cancelled_at, du.created_at
    FROM public.doctor_unavailability AS du
    LEFT JOIN public.doctors AS d ON d.id = du.doctor_id
    LEFT JOIN public.profiles AS pr ON pr.id = d.profile_id
    WHERE (p_doctor_id IS NULL OR du.doctor_id = p_doctor_id OR du.doctor_id IS NULL)
    ORDER BY du.starts_at DESC;
  ELSE
    RAISE EXCEPTION 'FORBIDDEN: Not authorized to view leave records.' USING ERRCODE = '42501';
  END IF;
END;
$$;

-- 3. Harden create_doctor_schedule
CREATE OR REPLACE FUNCTION public.create_doctor_schedule(
  p_day_of_week smallint,
  p_start_time time,
  p_end_time time,
  p_doctor_id uuid DEFAULT NULL,
  p_effective_from date DEFAULT CURRENT_DATE,
  p_effective_until date DEFAULT NULL
)
RETURNS public.doctor_schedules
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := private.current_user_role();
  v_target uuid;
  v_doc public.doctors%ROWTYPE;
  v_hs public.hospital_settings%ROWTYPE;
  v_sched public.doctor_schedules%ROWTYPE;
  v_min_dur integer;
  v_window_mins integer;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  IF v_role = 'doctor' THEN
    v_target := private.current_doctor_id();
    IF v_target IS NULL THEN
      RAISE EXCEPTION 'FORBIDDEN: Active doctor profile required.' USING ERRCODE = '42501';
    END IF;
    IF p_doctor_id IS NOT NULL AND p_doctor_id IS DISTINCT FROM v_target THEN
      RAISE EXCEPTION 'FORBIDDEN: Doctors may only manage their own schedules.' USING ERRCODE = '42501';
    END IF;
  ELSIF v_role = 'admin' THEN
    v_target := p_doctor_id;
  ELSE
    RAISE EXCEPTION 'FORBIDDEN: Only doctors or Admin may create schedules.' USING ERRCODE = '42501';
  END IF;

  IF v_target IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Doctor ID is required.' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM public.doctors WHERE id = v_target FOR UPDATE;
  SELECT * INTO v_doc FROM public.doctors WHERE id = v_target;
  IF NOT FOUND OR v_doc.status <> 'active' THEN
    RAISE EXCEPTION 'FORBIDDEN: Active doctor profile required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_hs FROM public.hospital_settings WHERE id = 1;

  IF NOT (p_day_of_week = ANY(v_hs.open_days_of_week)) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Selected day is outside hospital operating days (Sundays closed).'
      USING ERRCODE = '22023';
  END IF;

  IF p_end_time <= p_start_time
     OR p_start_time < v_hs.operating_start_time
     OR p_end_time > v_hs.operating_end_time THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Schedule must remain within central hospital operating hours.'
      USING ERRCODE = '22023';
  END IF;

  IF (EXTRACT(EPOCH FROM (p_start_time - v_hs.operating_start_time))::integer % (v_hs.slot_grid_minutes * 60)) <> 0
     OR (EXTRACT(EPOCH FROM (p_end_time - v_hs.operating_start_time))::integer % (v_hs.slot_grid_minutes * 60)) <> 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Schedule start and end times must align to the %-minute slot grid.',
      v_hs.slot_grid_minutes
      USING ERRCODE = '22023';
  END IF;

  SELECT pg_catalog.min(d) INTO v_min_dur FROM unnest(v_doc.offered_durations_minutes) AS d;
  v_window_mins := (EXTRACT(EPOCH FROM (p_end_time - p_start_time)) / 60)::integer;
  IF v_window_mins < COALESCE(v_min_dur, 15) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Schedule window must be at least % minutes long to fit your shortest offered appointment.',
      COALESCE(v_min_dur, 15)
      USING ERRCODE = '22023';
  END IF;

  IF p_effective_until IS NOT NULL AND p_effective_until < p_effective_from THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Effective end date cannot precede start date.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.doctor_schedules (
    doctor_id, day_of_week, start_time, end_time, effective_from, effective_until, is_active
  )
  VALUES (
    v_target, p_day_of_week, p_start_time, p_end_time, COALESCE(p_effective_from, CURRENT_DATE), p_effective_until, true
  )
  RETURNING * INTO v_sched;

  PERFORM private.write_audit_log(
    v_uid, v_role, 'doctor.schedule_created', 'doctor_schedule', v_sched.id, NULL,
    'Added schedule window for ' || v_doc.doctor_code,
    pg_catalog.jsonb_build_object('doctor_id', v_target, 'day_of_week', p_day_of_week)
  );

  RETURN v_sched;
EXCEPTION
  WHEN exclusion_violation THEN
    RAISE EXCEPTION 'SCHEDULE_OVERLAP: This schedule window overlaps an existing active window on the same day.'
      USING ERRCODE = '23P01';
END;
$$;

-- 4. Harden create_doctor_leave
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
    IF v_target IS NULL THEN
      RAISE EXCEPTION 'FORBIDDEN: Active doctor profile required.' USING ERRCODE = '42501';
    END IF;
    IF p_doctor_id IS NOT NULL AND p_doctor_id IS DISTINCT FROM v_target THEN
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

  IF v_target IS NOT NULL THEN
    PERFORM 1 FROM public.doctors WHERE id = v_target FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Doctor not found.' USING ERRCODE = 'P0002';
    END IF;
  ELSE
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('mediflow_hospital_holidays'));
    PERFORM 1 FROM public.doctors WHERE status = 'active' ORDER BY id ASC FOR UPDATE;
  END IF;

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

-- 5. Harden respond_to_replacement_proposal with IS DISTINCT FROM
CREATE OR REPLACE FUNCTION public.respond_to_replacement_proposal(
  p_task_id uuid,
  p_accept boolean,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_pat_id uuid := private.get_my_self_patient_id();
  v_task public.resolution_tasks%ROWTYPE;
  v_appt public.appointments%ROWTYPE;
  v_new_appt public.appointments%ROWTYPE;
  v_note text := NULLIF(pg_catalog.btrim(p_note), '');
BEGIN
  IF v_uid IS NULL OR v_pat_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: Authenticated patient required.' USING ERRCODE = '42501';
  END IF;

  SELECT rt.appointment_id, rt.proposed_doctor_id, a.doctor_id
  INTO v_task.appointment_id, v_task.proposed_doctor_id, v_appt.doctor_id
  FROM public.resolution_tasks AS rt
  JOIN public.appointments AS a ON a.id = rt.appointment_id
  WHERE rt.id = p_task_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Proposal not found.' USING ERRCODE = 'P0002';
  END IF;

  IF p_accept AND v_task.proposed_doctor_id IS NOT NULL THEN
    IF v_appt.doctor_id <= v_task.proposed_doctor_id THEN
      PERFORM 1 FROM public.doctors WHERE id = v_appt.doctor_id FOR UPDATE;
      IF v_task.proposed_doctor_id <> v_appt.doctor_id THEN
        PERFORM 1 FROM public.doctors WHERE id = v_task.proposed_doctor_id FOR UPDATE;
      END IF;
    ELSE
      PERFORM 1 FROM public.doctors WHERE id = v_task.proposed_doctor_id FOR UPDATE;
      PERFORM 1 FROM public.doctors WHERE id = v_appt.doctor_id FOR UPDATE;
    END IF;
  END IF;

  SELECT * INTO v_task FROM public.resolution_tasks WHERE id = p_task_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Proposal not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_appt FROM public.appointments WHERE id = v_task.appointment_id;
  IF v_appt.patient_id IS DISTINCT FROM v_pat_id THEN
    RAISE EXCEPTION 'FORBIDDEN: You can only respond to your own appointment proposals.' USING ERRCODE = '42501';
  END IF;

  IF v_task.status <> 'proposal_pending_patient' THEN
    RAISE EXCEPTION 'INVALID_STATE: This proposal is no longer awaiting a response.' USING ERRCODE = 'P0001';
  END IF;

  IF p_accept THEN
    v_new_appt := public.reschedule_appointment(
      v_appt.id,
      v_task.proposed_slot_start,
      v_task.proposed_duration_minutes,
      v_task.proposed_doctor_id,
      COALESCE(v_note, 'Patient accepted proposed replacement appointment'),
      NULL
    );

    UPDATE public.resolution_tasks
    SET
      status = 'accepted',
      patient_responded_at = pg_catalog.now(),
      patient_response_note = v_note,
      resolved_at = pg_catalog.now()
    WHERE id = v_task.id
    RETURNING * INTO v_task;

    INSERT INTO public.appointment_events (appointment_id, event_type, actor_id, actor_role, reason)
    VALUES (v_appt.id, 'replacement_accepted', v_uid, 'patient', v_note);

    PERFORM private.write_audit_log(
      v_uid, 'patient', 'resolution_task.proposal_accepted', 'resolution_task', v_task.id, v_pat_id,
      'Patient accepted replacement appointment ' || v_new_appt.appointment_code
    );

    RETURN pg_catalog.jsonb_build_object(
      'status', 'accepted',
      'new_appointment_id', v_new_appt.id,
      'new_appointment_code', v_new_appt.appointment_code
    );
  ELSE
    UPDATE public.resolution_tasks
    SET
      status = 'rejected_needs_manual_assist',
      patient_responded_at = pg_catalog.now(),
      patient_response_note = v_note
    WHERE id = v_task.id
    RETURNING * INTO v_task;

    INSERT INTO public.appointment_events (appointment_id, event_type, actor_id, actor_role, reason)
    VALUES (v_appt.id, 'replacement_rejected', v_uid, 'patient', v_note);

    PERFORM private.write_audit_log(
      v_uid, 'patient', 'resolution_task.proposal_rejected', 'resolution_task', v_task.id, v_pat_id,
      'Patient declined proposed replacement for ' || v_appt.appointment_code || '; routed to manual assistance.'
    );

    RETURN pg_catalog.jsonb_build_object('status', 'rejected_needs_manual_assist');
  END IF;
END;
$$;
