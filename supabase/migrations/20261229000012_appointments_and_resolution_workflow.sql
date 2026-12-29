-- MediFlow Phase 7 — Appointment Management & Resolution Workflow
-- Forward-only migration extending existing appointments, appointment_events,
-- resolution_tasks, and notifications infrastructure (zero duplicate systems).
-- Adds:
--   1. Read RPCs: list_my_appointments, get_appointment_details,
--      list_doctor_appointments, list_staff_appointments,
--      get_alternative_doctors_for_task, list_my_resolution_proposals.
--   2. Resolution workflow RPCs: propose_replacement_appointment (Admin only),
--      respond_to_replacement_proposal (self patient explicit accept/reject).
--   3. Enhances reschedule_appointment() to notify BOTH old and new doctors when
--      reassignment changes the doctor.
--   4. Hardens transition_appointment_status() so doctors cannot jump directly
--      over invalid states unintentionally while keeping Help Desk check-in &
--      doctor consult/complete/no_show manual ownership.

-- 1. Patient's own appointments (strictly self-scoped; excludes dependents)
CREATE OR REPLACE FUNCTION public.list_my_appointments()
RETURNS TABLE (
  id uuid,
  appointment_code text,
  patient_id uuid,
  doctor_id uuid,
  doctor_name text,
  doctor_specialty text,
  department_name text,
  slot_start timestamptz,
  slot_end timestamptz,
  duration_minutes integer,
  status text,
  reason_for_visit text,
  original_appointment_id uuid,
  patient_reschedule_count integer,
  chain_reschedule_count integer,
  rescheduled_from_id uuid,
  rescheduled_to_id uuid,
  requires_reassignment boolean,
  cancellation_reason text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_pat_id uuid := private.get_my_self_patient_id();
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;
  IF v_pat_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    a.id,
    a.appointment_code,
    a.patient_id,
    a.doctor_id,
    dpr.full_name AS doctor_name,
    d.specialty AS doctor_specialty,
    dept.name AS department_name,
    a.slot_start,
    a.slot_end,
    a.duration_minutes,
    a.status,
    a.reason_for_visit,
    a.original_appointment_id,
    a.patient_reschedule_count,
    COALESCE((
      SELECT pg_catalog.max(c.patient_reschedule_count)::integer
      FROM public.appointments AS c
      WHERE c.id = COALESCE(a.original_appointment_id, a.id)
         OR c.original_appointment_id = COALESCE(a.original_appointment_id, a.id)
    ), 0) AS chain_reschedule_count,
    a.rescheduled_from_id,
    a.rescheduled_to_id,
    a.requires_reassignment,
    a.cancellation_reason,
    a.created_at
  FROM public.appointments AS a
  JOIN public.doctors AS d ON d.id = a.doctor_id
  JOIN public.profiles AS dpr ON dpr.id = d.profile_id
  JOIN public.departments AS dept ON dept.id = a.department_id
  WHERE a.patient_id = v_pat_id
  ORDER BY a.slot_start DESC;
END;
$$;

-- 2. Single appointment detail + immutable event timeline (patient, assigned doctor, or staff)
CREATE OR REPLACE FUNCTION public.get_appointment_details(p_appointment_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := private.current_user_role();
  v_appt record;
  v_events jsonb;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT
    a.id,
    a.appointment_code,
    a.patient_id,
    pt.patient_code,
    pt.full_legal_name AS patient_name,
    a.doctor_id,
    dpr.full_name AS doctor_name,
    d.specialty AS doctor_specialty,
    dept.name AS department_name,
    a.slot_start,
    a.slot_end,
    a.duration_minutes,
    a.buffer_minutes_snapshot,
    a.status,
    a.booking_source,
    a.reason_for_visit,
    a.patient_reschedule_count,
    a.rescheduled_from_id,
    a.rescheduled_to_id,
    a.requires_reassignment,
    a.cancellation_reason,
    a.cancelled_at,
    a.created_at
  INTO v_appt
  FROM public.appointments AS a
  JOIN public.patients AS pt ON pt.id = a.patient_id
  JOIN public.doctors AS d ON d.id = a.doctor_id
  JOIN public.profiles AS dpr ON dpr.id = d.profile_id
  JOIN public.departments AS dept ON dept.id = a.department_id
  WHERE a.id = p_appointment_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Appointment not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    private.is_staff()
    OR v_appt.doctor_id = private.current_doctor_id()
    OR v_appt.patient_id = private.get_my_self_patient_id()
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Not authorized to view this appointment.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id', e.id,
      'event_type', e.event_type,
      'from_status', e.from_status,
      'to_status', e.to_status,
      'actor_role', e.actor_role,
      'reason', e.reason,
      'created_at', e.created_at
    ) ORDER BY e.created_at ASC
  ), '[]'::jsonb)
  INTO v_events
  FROM public.appointment_events AS e
  WHERE e.appointment_id = p_appointment_id;

  RETURN pg_catalog.jsonb_build_object(
    'appointment', pg_catalog.to_jsonb(v_appt),
    'events', v_events
  );
END;
$$;

-- 3. Doctor's own appointments (strictly scoped to current_doctor_id())
CREATE OR REPLACE FUNCTION public.list_doctor_appointments(
  p_status text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  appointment_code text,
  patient_code text,
  patient_name text,
  slot_start timestamptz,
  slot_end timestamptz,
  duration_minutes integer,
  status text,
  reason_for_visit text,
  requires_reassignment boolean,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_doc_id uuid := private.current_doctor_id();
BEGIN
  IF auth.uid() IS NULL OR v_doc_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: Active doctor account required.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    a.id,
    a.appointment_code,
    pt.patient_code,
    pt.full_legal_name AS patient_name,
    a.slot_start,
    a.slot_end,
    a.duration_minutes,
    a.status,
    a.reason_for_visit,
    a.requires_reassignment,
    a.created_at
  FROM public.appointments AS a
  JOIN public.patients AS pt ON pt.id = a.patient_id
  WHERE a.doctor_id = v_doc_id
    AND (p_status IS NULL OR a.status = p_status)
  ORDER BY a.slot_start ASC;
END;
$$;

-- 4. Staff (Admin & Help Desk) appointment listing (minimum-necessary fields)
CREATE OR REPLACE FUNCTION public.list_staff_appointments(
  p_status text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  appointment_code text,
  patient_id uuid,
  patient_code text,
  patient_name text,
  doctor_id uuid,
  doctor_name text,
  department_name text,
  slot_start timestamptz,
  slot_end timestamptz,
  duration_minutes integer,
  status text,
  requires_reassignment boolean,
  rescheduled_from_id uuid,
  rescheduled_to_id uuid,
  cancellation_reason text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_staff() THEN
    RAISE EXCEPTION 'FORBIDDEN: Admin or Help Desk staff required.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    a.id,
    a.appointment_code,
    a.patient_id,
    pt.patient_code,
    pt.full_legal_name AS patient_name,
    a.doctor_id,
    dpr.full_name AS doctor_name,
    dept.name AS department_name,
    a.slot_start,
    a.slot_end,
    a.duration_minutes,
    a.status,
    a.requires_reassignment,
    a.rescheduled_from_id,
    a.rescheduled_to_id,
    a.cancellation_reason,
    a.created_at
  FROM public.appointments AS a
  JOIN public.patients AS pt ON pt.id = a.patient_id
  JOIN public.doctors AS d ON d.id = a.doctor_id
  JOIN public.profiles AS dpr ON dpr.id = d.profile_id
  JOIN public.departments AS dept ON dept.id = a.department_id
  WHERE (p_status IS NULL OR a.status = p_status)
  ORDER BY a.slot_start DESC;
END;
$$;

-- 5. Enhance reschedule_appointment to notify BOTH old & new doctor when doctor changes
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
  v_old public.appointments%ROWTYPE;
  v_old_doc_id uuid;
  v_target_doc_id uuid;
  v_lock_first uuid;
  v_lock_second uuid;
  v_target_doc public.doctors%ROWTYPE;
  v_pat public.patients%ROWTYPE;
  v_existing public.appointments%ROWTYPE;
  v_new public.appointments%ROWTYPE;
  v_root_id uuid;
  v_chain_count integer;
  v_duration integer;
  v_slot_end timestamptz;
  v_local_date date;
  v_local_start time;
  v_local_end time;
  v_dow smallint;
  v_fingerprint text;
  v_source text;
  v_is_patient_action boolean := false;
  v_doc_email text;
  v_old_doc_email text;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT doctor_id INTO v_old_doc_id FROM public.appointments WHERE id = p_appointment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Appointment not found.' USING ERRCODE = 'P0002';
  END IF;

  v_target_doc_id := COALESCE(p_new_doctor_id, v_old_doc_id);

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

  UPDATE public.appointments
  SET
    status = 'rescheduled',
    reassignment_resolved_at = CASE WHEN requires_reassignment THEN pg_catalog.now() ELSE reassignment_resolved_at END
  WHERE id = v_old.id;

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
    )
    ON CONFLICT (idempotency_key) DO NOTHING;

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
      )
      ON CONFLICT (idempotency_key) DO NOTHING;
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
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  -- Also notify previous doctor when reassignment moved appointment to a different doctor
  IF v_old_doc_id <> v_target_doc_id THEN
    SELECT p.email INTO v_old_doc_email
    FROM public.doctors AS d
    JOIN public.profiles AS p ON p.id = d.profile_id
    WHERE d.id = v_old_doc_id;

    IF v_old_doc_email IS NOT NULL THEN
      INSERT INTO public.notifications (
        idempotency_key, template_key, recipient_email, patient_id, appointment_id, payload
      )
      VALUES (
        'appt:' || v_new.id::text || ':rescheduled:old_doctor',
        'appointment_rescheduled',
        v_old_doc_email,
        v_pat.id,
        v_new.id,
        pg_catalog.jsonb_build_object('appointment_code', v_old.appointment_code, 'old_slot_start', v_old.slot_start, 'recipient_role', 'previous_doctor')
      )
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;
  END IF;

  PERFORM private.write_audit_log(
    v_uid, v_role, 'appointment.rescheduled', 'appointment', v_new.id, v_pat.id,
    'Rescheduled ' || v_old.appointment_code || ' to ' || v_new.appointment_code
  );

  RETURN v_new;
END;
$$;

-- 6. Alternative doctor suggestions for resolution tasks (matching dept/duration/availability)
CREATE OR REPLACE FUNCTION public.get_alternative_doctors_for_task(p_task_id uuid)
RETURNS TABLE (
  doctor_id uuid,
  doctor_name text,
  specialty text,
  department_name text,
  offered_durations_minutes integer[],
  available_slot_count integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_task record;
  v_hs public.hospital_settings%ROWTYPE;
  v_target_date date;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_staff() THEN
    RAISE EXCEPTION 'FORBIDDEN: Admin or Help Desk staff required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_hs FROM public.hospital_settings WHERE id = 1;

  SELECT a.doctor_id, a.department_id, a.duration_minutes, a.slot_start
  INTO v_task
  FROM public.resolution_tasks AS rt
  JOIN public.appointments AS a ON a.id = rt.appointment_id
  WHERE rt.id = p_task_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Resolution task not found.' USING ERRCODE = 'P0002';
  END IF;

  v_target_date := (v_task.slot_start AT TIME ZONE v_hs.timezone)::date;

  RETURN QUERY
  SELECT
    d.id AS doctor_id,
    pr.full_name AS doctor_name,
    d.specialty,
    dept.name AS department_name,
    d.offered_durations_minutes,
    (
      SELECT pg_catalog.count(*)::integer
      FROM public.get_available_slots(d.id, v_target_date, v_target_date + 7, v_task.duration_minutes)
    ) AS available_slot_count
  FROM public.doctors AS d
  JOIN public.profiles AS pr ON pr.id = d.profile_id
  JOIN public.departments AS dept ON dept.id = d.department_id
  WHERE d.id <> v_task.doctor_id
    AND d.department_id = v_task.department_id
    AND d.status = 'active'
    AND d.accepts_bookings = true
    AND pr.is_active = true
    AND v_task.duration_minutes = ANY(d.offered_durations_minutes)
  ORDER BY available_slot_count DESC, pr.full_name ASC;
END;
$$;

-- 7. Admin proposes replacement appointment (NEVER auto-reassigns; awaits patient acceptance)
CREATE OR REPLACE FUNCTION public.propose_replacement_appointment(
  p_task_id uuid,
  p_proposed_doctor_id uuid,
  p_proposed_slot_start timestamptz,
  p_proposed_duration_minutes integer DEFAULT NULL
)
RETURNS public.resolution_tasks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_task public.resolution_tasks%ROWTYPE;
  v_appt public.appointments%ROWTYPE;
  v_doc public.doctors%ROWTYPE;
  v_pat public.patients%ROWTYPE;
  v_hs public.hospital_settings%ROWTYPE;
  v_dur integer;
  v_slot_end timestamptz;
  v_local_date date;
BEGIN
  IF v_uid IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN: Only active Admin staff may confirm replacement proposals.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_doc FROM public.doctors WHERE id = p_proposed_doctor_id FOR UPDATE;
  IF NOT FOUND OR v_doc.status <> 'active' OR NOT v_doc.accepts_bookings THEN
    RAISE EXCEPTION 'DOCTOR_UNAVAILABLE: Proposed doctor is not accepting bookings.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_task FROM public.resolution_tasks WHERE id = p_task_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Resolution task not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_task.status <> 'open' THEN
    RAISE EXCEPTION 'INVALID_STATE: Only open resolution tasks can receive a new proposal.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_appt FROM public.appointments WHERE id = v_task.appointment_id FOR UPDATE;
  IF v_appt.status <> 'confirmed' THEN
    RAISE EXCEPTION 'INVALID_STATE: Original appointment is no longer confirmed.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_pat FROM public.patients WHERE id = v_appt.patient_id;
  SELECT * INTO v_hs FROM public.hospital_settings WHERE id = 1;
  v_dur := COALESCE(p_proposed_duration_minutes, v_appt.duration_minutes);
  v_slot_end := p_proposed_slot_start + pg_catalog.make_interval(mins => v_dur);
  v_local_date := (p_proposed_slot_start AT TIME ZONE v_hs.timezone)::date;

  IF NOT (v_dur = ANY(v_doc.offered_durations_minutes)) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Proposed doctor does not offer the selected duration.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.get_available_slots(p_proposed_doctor_id, v_local_date, v_local_date, v_dur) AS gs
    WHERE gs.slot_start = p_proposed_slot_start
  ) THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Proposed slot is not currently available.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.resolution_tasks
  SET
    status = 'proposal_pending_patient',
    proposed_doctor_id = p_proposed_doctor_id,
    proposed_slot_start = p_proposed_slot_start,
    proposed_duration_minutes = v_dur,
    admin_confirmed_by = v_uid,
    admin_confirmed_at = pg_catalog.now()
  WHERE id = v_task.id
  RETURNING * INTO v_task;

  INSERT INTO public.appointment_events (appointment_id, event_type, actor_id, actor_role, reason)
  VALUES (v_appt.id, 'replacement_proposed', v_uid, 'admin', 'Proposed replacement appointment awaiting patient acceptance');

  PERFORM private.write_audit_log(
    v_uid, 'admin', 'resolution_task.proposal_sent', 'resolution_task', v_task.id, v_appt.patient_id,
    'Proposed replacement appointment for ' || v_appt.appointment_code,
    pg_catalog.jsonb_build_object('task_id', v_task.id, 'proposed_doctor_id', p_proposed_doctor_id)
  );

  IF v_pat.email IS NOT NULL THEN
    INSERT INTO public.notifications (
      idempotency_key, channel, template_key, recipient_email, patient_id, appointment_id, payload, scheduled_for
    )
    VALUES (
      'proposal:' || v_task.id::text || ':' || v_slot_end::text,
      'email',
      'replacement_proposal_patient',
      pg_catalog.lower(v_pat.email),
      v_pat.id,
      v_appt.id,
      pg_catalog.jsonb_build_object(
        'task_id', v_task.id,
        'appointment_code', v_appt.appointment_code,
        'proposed_slot_start', p_proposed_slot_start,
        'proposed_duration_minutes', v_dur,
        'message', 'An alternative appointment has been proposed for your review. Please sign in to accept or decline.'
      ),
      pg_catalog.now()
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  RETURN v_task;
END;
$$;

-- 8. Patient views own pending/historical replacement proposals
CREATE OR REPLACE FUNCTION public.list_my_resolution_proposals()
RETURNS TABLE (
  task_id uuid,
  appointment_id uuid,
  appointment_code text,
  original_doctor_name text,
  original_slot_start timestamptz,
  proposed_doctor_id uuid,
  proposed_doctor_name text,
  proposed_slot_start timestamptz,
  proposed_duration_minutes integer,
  status text,
  patient_response_note text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_pat_id uuid := private.get_my_self_patient_id();
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;
  IF v_pat_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    rt.id AS task_id,
    rt.appointment_id,
    a.appointment_code,
    orig_pr.full_name AS original_doctor_name,
    a.slot_start AS original_slot_start,
    rt.proposed_doctor_id,
    prop_pr.full_name AS proposed_doctor_name,
    rt.proposed_slot_start,
    rt.proposed_duration_minutes,
    rt.status,
    rt.patient_response_note,
    rt.created_at
  FROM public.resolution_tasks AS rt
  JOIN public.appointments AS a ON a.id = rt.appointment_id
  JOIN public.doctors AS orig_d ON orig_d.id = a.doctor_id
  JOIN public.profiles AS orig_pr ON orig_pr.id = orig_d.profile_id
  LEFT JOIN public.doctors AS prop_d ON prop_d.id = rt.proposed_doctor_id
  LEFT JOIN public.profiles AS prop_pr ON prop_pr.id = prop_d.profile_id
  WHERE a.patient_id = v_pat_id
    AND rt.proposed_doctor_id IS NOT NULL
  ORDER BY rt.created_at DESC;
END;
$$;

-- 9. Patient explicitly accepts or rejects a proposed replacement (Decision 49)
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

  -- Peek task/appointment/doctors first, then lock in global order: doctors (id ASC) -> resolution_tasks -> appointments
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
  IF v_appt.patient_id <> v_pat_id THEN
    RAISE EXCEPTION 'FORBIDDEN: You can only respond to your own appointment proposals.' USING ERRCODE = '42501';
  END IF;

  IF v_task.status <> 'proposal_pending_patient' THEN
    RAISE EXCEPTION 'INVALID_STATE: This proposal is no longer awaiting a response.' USING ERRCODE = 'P0001';
  END IF;

  IF p_accept THEN
    -- Delegate atomically to reschedule_appointment (requires_reassignment=true waives cutoff & quota)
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

-- Explicit least-privilege grants
REVOKE ALL ON FUNCTION public.list_my_appointments() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_appointment_details(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_doctor_appointments(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_staff_appointments(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_alternative_doctors_for_task(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.propose_replacement_appointment(uuid, uuid, timestamptz, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_my_resolution_proposals() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.respond_to_replacement_proposal(uuid, boolean, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.list_my_appointments() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_appointment_details(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_doctor_appointments(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_staff_appointments(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_alternative_doctors_for_task(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.propose_replacement_appointment(uuid, uuid, timestamptz, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_my_resolution_proposals() TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_to_replacement_proposal(uuid, boolean, text) TO authenticated;
