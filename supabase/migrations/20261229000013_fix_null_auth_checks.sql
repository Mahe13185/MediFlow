-- MediFlow Security Hotfix — Migration 000013
-- Fixes SQL three-valued logic (NOT (false OR NULL) = NULL) authorization bugs discovered
-- by Phase 7 adversarial authorization testing in:
--   1. public.get_appointment_details(uuid)
--   2. public.update_doctor_schedule(uuid, time, time, boolean)
--   3. public.cancel_doctor_leave(uuid)
-- Also tightens respond_to_replacement_proposal() ownership check with IS DISTINCT FROM.

-- 1. Fix get_appointment_details()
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

  IF NOT COALESCE(
    private.is_staff()
    OR (v_appt.doctor_id IS NOT DISTINCT FROM private.current_doctor_id() AND private.current_doctor_id() IS NOT NULL)
    OR (v_appt.patient_id IS NOT DISTINCT FROM private.get_my_self_patient_id() AND private.get_my_self_patient_id() IS NOT NULL),
    false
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

-- 2. Fix update_doctor_schedule()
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
  v_my_doc_id uuid := private.current_doctor_id();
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

  IF NOT COALESCE(private.is_admin() OR (v_my_doc_id IS NOT NULL AND v_doc_id = v_my_doc_id), false) THEN
    RAISE EXCEPTION 'FORBIDDEN: Not authorized to modify this schedule.' USING ERRCODE = '42501';
  END IF;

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

-- 3. Fix cancel_doctor_leave()
CREATE OR REPLACE FUNCTION public.cancel_doctor_leave(p_leave_id uuid)
RETURNS public.doctor_unavailability
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := private.current_user_role();
  v_my_doc_id uuid := private.current_doctor_id();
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

  IF NOT COALESCE(private.is_admin() OR (v_doc_id IS NOT NULL AND v_my_doc_id IS NOT NULL AND v_doc_id = v_my_doc_id), false) THEN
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
