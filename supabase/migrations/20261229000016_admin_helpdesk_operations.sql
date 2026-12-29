-- MediFlow Phase 10 — Admin & Help Desk Operational RPCs
-- Forward-only migration: never modifies 000001–000015.
-- Adds:
--   1. get_admin_dashboard_stats() (active admin only)
--   2. get_helpdesk_dashboard_stats() (active staff: receptionist/admin)
--   3. search_patients_for_staff() (minimum-necessary lookup + audit event)
--   4. get_patient_appointments_for_staff() (patient appointment visibility for staff)
--   5. register_walkin_patient() (no-email walk-in, mandatory mobile, duplicate guard, MF-YYYY-000001)
--   6. list_audit_logs_admin() (read-only paginated audit viewer for admin)
--   7. get_hospital_settings_admin() & update_hospital_settings_admin() (validated + audited)
--
-- All SECURITY DEFINER functions enforce SET search_path = '', explicit schema qualification,
-- COALESCE NULL-safe auth checks, and strict REVOKE/GRANT permissions.

-- =============================================================================
-- 1. Live Admin Dashboard Stats
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_admin_dashboard_stats()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tz text := 'Asia/Kolkata';
  v_today date;
BEGIN
  IF auth.uid() IS NULL OR NOT COALESCE(private.is_admin(), false) THEN
    RAISE EXCEPTION 'FORBIDDEN: Only active Admin staff may view dashboard statistics.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(timezone, 'Asia/Kolkata') INTO v_tz
  FROM public.hospital_settings WHERE id = 1;
  v_today := (pg_catalog.now() AT TIME ZONE v_tz)::date;

  RETURN pg_catalog.jsonb_build_object(
    'active_patients', (SELECT count(*) FROM public.patients WHERE is_active = true),
    'active_doctors', (SELECT count(*) FROM public.doctors WHERE status = 'active'),
    'pending_doctor_applications', (SELECT count(*) FROM public.doctor_applications WHERE status = 'pending'),
    'pending_credential_requests', (SELECT count(*) FROM public.doctor_profile_change_requests WHERE status = 'pending'),
    'pending_identity_requests', (SELECT count(*) FROM public.patient_identity_change_requests WHERE status = 'pending'),
    'open_resolution_tasks', (
      SELECT count(*) FROM public.resolution_tasks
      WHERE status IN ('open', 'proposal_pending_patient', 'rejected_needs_manual_assist')
    ),
    'todays_appointments', (
      SELECT count(*) FROM public.appointments
      WHERE (slot_start AT TIME ZONE v_tz)::date = v_today
        AND status NOT IN ('rescheduled')
    ),
    'failed_notifications', (
      SELECT count(*) FROM public.notifications
      WHERE status IN ('failed', 'permanently_failed', 'bounced')
    ),
    'audit_events', (SELECT count(*) FROM public.audit_logs)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_dashboard_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_dashboard_stats() TO authenticated;

-- =============================================================================
-- 2. Live Help Desk Dashboard Stats
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_helpdesk_dashboard_stats()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tz text := 'Asia/Kolkata';
  v_today date;
BEGIN
  IF auth.uid() IS NULL OR NOT COALESCE(private.is_staff(), false) THEN
    RAISE EXCEPTION 'FORBIDDEN: Active Help Desk or Admin staff required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(timezone, 'Asia/Kolkata') INTO v_tz
  FROM public.hospital_settings WHERE id = 1;
  v_today := (pg_catalog.now() AT TIME ZONE v_tz)::date;

  RETURN pg_catalog.jsonb_build_object(
    'todays_appointments', (
      SELECT count(*) FROM public.appointments
      WHERE (slot_start AT TIME ZONE v_tz)::date = v_today
        AND status NOT IN ('rescheduled')
    ),
    'awaiting_checkin', (
      SELECT count(*) FROM public.appointments
      WHERE (slot_start AT TIME ZONE v_tz)::date = v_today
        AND status = 'confirmed'
    ),
    'pending_identity_requests', (SELECT count(*) FROM public.patient_identity_change_requests WHERE status = 'pending'),
    'open_resolution_tasks', (
      SELECT count(*) FROM public.resolution_tasks
      WHERE status IN ('open', 'proposal_pending_patient', 'rejected_needs_manual_assist')
    ),
    'active_patients', (SELECT count(*) FROM public.patients WHERE is_active = true)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_helpdesk_dashboard_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_helpdesk_dashboard_stats() TO authenticated;

-- =============================================================================
-- 3. Staff Patient Lookup (minimum-necessary fields + search audit)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.search_patients_for_staff(
  p_query text DEFAULT NULL,
  p_limit integer DEFAULT 25
)
RETURNS TABLE (
  id uuid,
  patient_code text,
  full_legal_name text,
  date_of_birth date,
  email text,
  mobile_number text,
  is_email_notifications_enabled boolean,
  is_active boolean,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := private.current_user_role();
  v_q text := NULLIF(pg_catalog.btrim(COALESCE(p_query, '')), '');
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 25), 1), 50);
  v_pattern text;
  v_match_count integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT COALESCE(private.is_staff(), false) THEN
    RAISE EXCEPTION 'FORBIDDEN: Active Help Desk or Admin staff required.'
      USING ERRCODE = '42501';
  END IF;

  IF v_q IS NOT NULL THEN
    -- Escape ILIKE wildcards so user input cannot broaden matching unexpectedly
    v_pattern := '%' || pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  END IF;

  IF v_q IS NOT NULL THEN
    SELECT count(*)::integer INTO v_match_count
    FROM public.patients AS p
    WHERE p.patient_code ILIKE v_pattern ESCAPE '\'
       OR p.full_legal_name ILIKE v_pattern ESCAPE '\'
       OR p.mobile_number ILIKE v_pattern ESCAPE '\'
       OR COALESCE(p.email, '') ILIKE v_pattern ESCAPE '\';

    PERFORM private.write_audit_log(
      v_uid,
      v_role,
      'helpdesk.patient_lookup',
      'patient',
      NULL,
      NULL,
      'Staff performed patient lookup query.',
      pg_catalog.jsonb_build_object('query_length', pg_catalog.length(v_q), 'match_count', v_match_count)
    );
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.patient_code,
    p.full_legal_name,
    p.date_of_birth,
    p.email,
    p.mobile_number,
    p.is_email_notifications_enabled,
    p.is_active,
    p.created_at
  FROM public.patients AS p
  WHERE v_q IS NULL
     OR p.patient_code ILIKE v_pattern ESCAPE '\'
     OR p.full_legal_name ILIKE v_pattern ESCAPE '\'
     OR p.mobile_number ILIKE v_pattern ESCAPE '\'
     OR COALESCE(p.email, '') ILIKE v_pattern ESCAPE '\'
  ORDER BY p.created_at DESC
  LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.search_patients_for_staff(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_patients_for_staff(text, integer) TO authenticated;

-- =============================================================================
-- 4. Patient Appointments for Staff (used in Help Desk/Admin patient summary)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_patient_appointments_for_staff(p_patient_id uuid)
RETURNS TABLE (
  id uuid,
  appointment_code text,
  doctor_id uuid,
  doctor_name text,
  department_name text,
  slot_start timestamptz,
  slot_end timestamptz,
  duration_minutes integer,
  status text,
  requires_reassignment boolean,
  cancellation_reason text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT COALESCE(private.is_staff(), false) THEN
    RAISE EXCEPTION 'FORBIDDEN: Active Help Desk or Admin staff required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_patient_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Patient ID is required.' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    a.id,
    a.appointment_code,
    a.doctor_id,
    dpr.full_name AS doctor_name,
    dept.name AS department_name,
    a.slot_start,
    a.slot_end,
    a.duration_minutes,
    a.status,
    a.requires_reassignment,
    a.cancellation_reason,
    a.created_at
  FROM public.appointments AS a
  JOIN public.doctors AS d ON d.id = a.doctor_id
  JOIN public.profiles AS dpr ON dpr.id = d.profile_id
  JOIN public.departments AS dept ON dept.id = a.department_id
  WHERE a.patient_id = p_patient_id
  ORDER BY a.slot_start DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_patient_appointments_for_staff(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_patient_appointments_for_staff(uuid) TO authenticated;

-- =============================================================================
-- 5. Walk-In / No-Email Patient Registration (Help Desk & Admin only)
--    - Mobile number mandatory; email optional (NULL disables email notifications)
--    - Uses advisory transaction lock + duplicate checks to prevent duplicates
--    - Uses private.next_patient_code() for concurrency-safe MF-YYYY-000001 IDs
--    - Never creates an auth account or weaker login path
-- =============================================================================
CREATE OR REPLACE FUNCTION public.register_walkin_patient(
  p_full_legal_name text,
  p_date_of_birth date,
  p_mobile_number text,
  p_email text DEFAULT NULL,
  p_gender text DEFAULT NULL,
  p_blood_group text DEFAULT NULL,
  p_address_line1 text DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_state text DEFAULT NULL,
  p_postal_code text DEFAULT NULL,
  p_emergency_contact_name text DEFAULT NULL,
  p_emergency_contact_phone text DEFAULT NULL
)
RETURNS public.patients
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := private.current_user_role();
  v_name text := pg_catalog.btrim(COALESCE(p_full_legal_name, ''));
  v_mobile text := pg_catalog.btrim(COALESCE(p_mobile_number, ''));
  v_mobile_digits text;
  v_email text := NULLIF(pg_catalog.lower(pg_catalog.btrim(COALESCE(p_email, ''))), '');
  v_code text;
  v_pat public.patients%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT COALESCE(private.is_staff(), false) THEN
    RAISE EXCEPTION 'FORBIDDEN: Only active Help Desk or Admin staff may register walk-in patients.'
      USING ERRCODE = '42501';
  END IF;

  IF pg_catalog.length(v_name) < 2 OR pg_catalog.length(v_name) > 120 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Full legal name must be between 2 and 120 characters.'
      USING ERRCODE = '22023';
  END IF;

  IF p_date_of_birth IS NULL OR p_date_of_birth > CURRENT_DATE OR p_date_of_birth < date '1900-01-01' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Valid date of birth is required.'
      USING ERRCODE = '22023';
  END IF;

  v_mobile_digits := pg_catalog.regexp_replace(v_mobile, '[^0-9]', '', 'g');
  IF pg_catalog.length(v_mobile_digits) < 7 OR pg_catalog.length(v_mobile_digits) > 15 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: A valid mobile number (7–15 digits) is required.'
      USING ERRCODE = '22023';
  END IF;

  IF v_email IS NOT NULL AND v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Email address format is invalid.'
      USING ERRCODE = '22023';
  END IF;

  -- Serialize concurrent walk-in registrations for same identity + mobile digits
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(pg_catalog.lower(v_name) || '|' || p_date_of_birth::text || '|' || v_mobile_digits)
  );

  IF EXISTS (
    SELECT 1 FROM public.patients AS p
    WHERE pg_catalog.lower(p.full_legal_name) = pg_catalog.lower(v_name)
      AND p.date_of_birth = p_date_of_birth
      AND pg_catalog.regexp_replace(p.mobile_number, '[^0-9]', '', 'g') = v_mobile_digits
  ) THEN
    RAISE EXCEPTION 'DUPLICATE_PATIENT: A patient with this name, date of birth, and mobile number already exists.'
      USING ERRCODE = '23505';
  END IF;

  IF v_email IS NOT NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('patient_email:' || v_email));
    IF EXISTS (SELECT 1 FROM public.patients AS p WHERE pg_catalog.lower(COALESCE(p.email, '')) = v_email) THEN
      RAISE EXCEPTION 'DUPLICATE_PATIENT: A patient record with this email address already exists.'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  v_code := private.next_patient_code(EXTRACT(YEAR FROM pg_catalog.now())::integer);

  INSERT INTO public.patients (
    patient_code,
    full_legal_name,
    date_of_birth,
    mobile_number,
    email,
    gender,
    blood_group,
    address_line1,
    city,
    state,
    postal_code,
    emergency_contact_name,
    emergency_contact_phone,
    is_email_notifications_enabled,
    is_active,
    created_by
  )
  VALUES (
    v_code,
    v_name,
    p_date_of_birth,
    v_mobile,
    v_email,
    NULLIF(pg_catalog.btrim(COALESCE(p_gender, '')), ''),
    NULLIF(pg_catalog.btrim(COALESCE(p_blood_group, '')), ''),
    NULLIF(pg_catalog.btrim(COALESCE(p_address_line1, '')), ''),
    NULLIF(pg_catalog.btrim(COALESCE(p_city, '')), ''),
    NULLIF(pg_catalog.btrim(COALESCE(p_state, '')), ''),
    NULLIF(pg_catalog.btrim(COALESCE(p_postal_code, '')), ''),
    NULLIF(pg_catalog.btrim(COALESCE(p_emergency_contact_name, '')), ''),
    NULLIF(pg_catalog.btrim(COALESCE(p_emergency_contact_phone, '')), ''),
    (v_email IS NOT NULL),
    true,
    v_uid
  )
  RETURNING * INTO v_pat;

  PERFORM private.write_audit_log(
    v_uid,
    v_role,
    'patient.walkin_registered',
    'patient',
    v_pat.id,
    v_pat.id,
    'Registered walk-in patient ' || v_pat.patient_code,
    pg_catalog.jsonb_build_object('has_email', (v_email IS NOT NULL), 'source', 'staff_walkin')
  );

  RETURN v_pat;
END;
$$;

REVOKE ALL ON FUNCTION public.register_walkin_patient(text, date, text, text, text, text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_walkin_patient(text, date, text, text, text, text, text, text, text, text, text, text) TO authenticated;

-- =============================================================================
-- 6. Read-Only Paginated Audit Log Viewer (active Admin only)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.list_audit_logs_admin(
  p_action text DEFAULT NULL,
  p_actor_role text DEFAULT NULL,
  p_entity_type text DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  actor_id uuid,
  actor_name text,
  actor_role text,
  action text,
  entity_type text,
  entity_id uuid,
  patient_id uuid,
  summary text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
  v_action text := NULLIF(pg_catalog.btrim(COALESCE(p_action, '')), '');
  v_role_filter text := NULLIF(pg_catalog.btrim(COALESCE(p_actor_role, '')), '');
  v_entity text := NULLIF(pg_catalog.btrim(COALESCE(p_entity_type, '')), '');
BEGIN
  IF auth.uid() IS NULL OR NOT COALESCE(private.is_admin(), false) THEN
    RAISE EXCEPTION 'FORBIDDEN: Only active Admin staff may inspect audit logs.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    al.id,
    al.actor_id,
    pr.full_name AS actor_name,
    al.actor_role,
    al.action,
    al.entity_type,
    al.entity_id,
    al.patient_id,
    al.summary,
    al.created_at
  FROM public.audit_logs AS al
  LEFT JOIN public.profiles AS pr ON pr.id = al.actor_id
  WHERE (v_action IS NULL OR al.action ILIKE '%' || v_action || '%')
    AND (v_role_filter IS NULL OR al.actor_role = v_role_filter)
    AND (v_entity IS NULL OR al.entity_type = v_entity)
  ORDER BY al.created_at DESC, al.id DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.list_audit_logs_admin(text, text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_audit_logs_admin(text, text, text, integer, integer) TO authenticated;

-- =============================================================================
-- 7. Hospital Settings Management (active Admin only, server-validated & audited)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_hospital_settings_admin()
RETURNS public.hospital_settings
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.hospital_settings%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT COALESCE(private.is_admin(), false) THEN
    RAISE EXCEPTION 'FORBIDDEN: Only active Admin staff may view hospital settings.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM public.hospital_settings WHERE id = 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Hospital settings record missing.' USING ERRCODE = 'P0002';
  END IF;
  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.get_hospital_settings_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_hospital_settings_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.update_hospital_settings_admin(
  p_hospital_name text,
  p_open_days_of_week smallint[],
  p_operating_start_time time,
  p_operating_end_time time,
  p_min_booking_lead_minutes integer,
  p_max_booking_horizon_days integer,
  p_slot_grid_minutes integer,
  p_default_buffer_minutes integer,
  p_patient_change_cutoff_hours integer,
  p_max_patient_reschedules integer,
  p_max_document_size_bytes bigint,
  p_doctor_post_consult_access_days integer DEFAULT NULL
)
RETURNS public.hospital_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_name text := pg_catalog.btrim(COALESCE(p_hospital_name, ''));
  v_row public.hospital_settings%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT COALESCE(private.is_admin(), false) THEN
    RAISE EXCEPTION 'FORBIDDEN: Only active Admin staff may update hospital settings.'
      USING ERRCODE = '42501';
  END IF;

  IF pg_catalog.length(v_name) < 2 OR pg_catalog.length(v_name) > 120 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Hospital name must be between 2 and 120 characters.'
      USING ERRCODE = '22023';
  END IF;

  IF p_open_days_of_week IS NULL OR pg_catalog.array_length(p_open_days_of_week, 1) IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Select at least one operating day.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT (p_open_days_of_week <@ ARRAY[0,1,2,3,4,5,6]::smallint[]) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Invalid day-of-week value.'
      USING ERRCODE = '22023';
  END IF;

  IF p_operating_start_time IS NULL OR p_operating_end_time IS NULL OR p_operating_end_time <= p_operating_start_time THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Closing time must be after opening time.'
      USING ERRCODE = '22023';
  END IF;

  IF p_slot_grid_minutes NOT IN (5, 10, 15, 20, 30, 60) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Slot grid must be 5, 10, 15, 20, 30, or 60 minutes.'
      USING ERRCODE = '22023';
  END IF;

  IF p_default_buffer_minutes < 0 OR p_default_buffer_minutes > 60 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Default buffer must be between 0 and 60 minutes.'
      USING ERRCODE = '22023';
  END IF;

  IF p_min_booking_lead_minutes < 0 OR p_min_booking_lead_minutes > 1440 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Minimum booking lead must be 0–1440 minutes.'
      USING ERRCODE = '22023';
  END IF;

  IF p_max_booking_horizon_days < 1 OR p_max_booking_horizon_days > 90 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Maximum booking horizon must be 1–90 days.'
      USING ERRCODE = '22023';
  END IF;

  IF p_patient_change_cutoff_hours < 0 OR p_patient_change_cutoff_hours > 72 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Patient change cutoff must be 0–72 hours.'
      USING ERRCODE = '22023';
  END IF;

  IF p_max_patient_reschedules < 0 OR p_max_patient_reschedules > 10 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Maximum patient reschedules must be 0–10.'
      USING ERRCODE = '22023';
  END IF;

  IF p_max_document_size_bytes < 1024 OR p_max_document_size_bytes > 52428800 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Max document size must be between 1 KB and 50 MB.'
      USING ERRCODE = '22023';
  END IF;

  IF p_doctor_post_consult_access_days IS NOT NULL AND p_doctor_post_consult_access_days < 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Post-consultation access days cannot be negative.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.hospital_settings
  SET
    hospital_name = v_name,
    open_days_of_week = p_open_days_of_week,
    operating_start_time = p_operating_start_time,
    operating_end_time = p_operating_end_time,
    min_booking_lead_minutes = p_min_booking_lead_minutes,
    max_booking_horizon_days = p_max_booking_horizon_days,
    slot_grid_minutes = p_slot_grid_minutes,
    default_buffer_minutes = p_default_buffer_minutes,
    patient_change_cutoff_hours = p_patient_change_cutoff_hours,
    max_patient_reschedules = p_max_patient_reschedules,
    max_document_size_bytes = p_max_document_size_bytes,
    doctor_post_consult_access_days = p_doctor_post_consult_access_days,
    updated_by = v_uid
  WHERE id = 1
  RETURNING * INTO v_row;

  PERFORM private.write_audit_log(
    v_uid,
    'admin',
    'hospital_settings.updated',
    'hospital_settings',
    NULL,
    NULL,
    'Updated hospital operational settings.',
    pg_catalog.jsonb_build_object(
      'slot_grid_minutes', p_slot_grid_minutes,
      'default_buffer_minutes', p_default_buffer_minutes,
      'max_booking_horizon_days', p_max_booking_horizon_days,
      'min_booking_lead_minutes', p_min_booking_lead_minutes,
      'patient_change_cutoff_hours', p_patient_change_cutoff_hours,
      'max_patient_reschedules', p_max_patient_reschedules
    )
  );

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.update_hospital_settings_admin(text, smallint[], time, time, integer, integer, integer, integer, integer, integer, bigint, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_hospital_settings_admin(text, smallint[], time, time, integer, integer, integer, integer, integer, integer, bigint, integer) TO authenticated;
