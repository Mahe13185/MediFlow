-- MediFlow Phase 6 Milestone 2 — Doctor Profile, Recurring Availability/Schedules & Leave Management
-- Extends existing tables & RPCs without modifying applied migrations:
--   1. Tightens private.protect_doctor_credential_columns() to check current_user = 'authenticated'.
--   2. Hardens public.doctor_profile_change_requests (constraints, no self-approval, one pending/doctor)
--      and revokes direct client INSERT/UPDATE on doctor_profile_change_requests & doctor_unavailability.
--   3. Adds doctor profile RPCs: get_my_doctor_profile, update_my_doctor_profile,
--      submit_doctor_profile_change_request, list_doctor_profile_change_requests,
--      review_doctor_profile_change_request.
--   4. Adds/extends schedule RPCs: list_doctor_schedules, create_doctor_schedule,
--      update_doctor_schedule (adds open-day + slot-grid validation), delete_doctor_schedule.
--   5. Adds leave & resolution RPCs: create_doctor_leave (preserves confirmed appointments,
--      flags requires_reassignment, opens resolution_tasks, queues patient outbox notifications),
--      cancel_doctor_leave, list_doctor_leaves, list_resolution_tasks, list_alternative_doctors.

-- 1. Tighten column-protection trigger to inspect current_user (not only GUC 'role')
CREATE OR REPLACE FUNCTION private.protect_doctor_credential_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user = 'authenticated' AND NOT private.is_admin() THEN
    IF NEW.doctor_code IS DISTINCT FROM OLD.doctor_code
       OR NEW.profile_id IS DISTINCT FROM OLD.profile_id
       OR NEW.department_id IS DISTINCT FROM OLD.department_id
       OR NEW.license_number IS DISTINCT FROM OLD.license_number
       OR NEW.qualifications IS DISTINCT FROM OLD.qualifications
       OR NEW.specialty IS DISTINCT FROM OLD.specialty
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.accepts_bookings IS DISTINCT FROM OLD.accepts_bookings
       OR NEW.deactivated_at IS DISTINCT FROM OLD.deactivated_at THEN
      RAISE EXCEPTION 'Credential and status fields require Admin approval.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.protect_doctor_credential_columns() FROM PUBLIC, anon, authenticated;

-- 2. Harden doctor_profile_change_requests constraints & enforce RPC-only writes
ALTER TABLE public.doctor_profile_change_requests
  DROP CONSTRAINT IF EXISTS dpcr_review_metadata,
  ADD CONSTRAINT dpcr_review_metadata
    CHECK (status = 'pending' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL));

ALTER TABLE public.doctor_profile_change_requests
  DROP CONSTRAINT IF EXISTS dpcr_no_self_approval,
  ADD CONSTRAINT dpcr_no_self_approval
    CHECK (reviewed_by IS NULL OR reviewed_by <> requested_by);

ALTER TABLE public.doctor_profile_change_requests
  DROP CONSTRAINT IF EXISTS dpcr_reject_reason,
  ADD CONSTRAINT dpcr_reject_reason
    CHECK (
      status <> 'rejected'
      OR (review_notes IS NOT NULL AND pg_catalog.length(pg_catalog.btrim(review_notes)) >= 5)
    );

CREATE UNIQUE INDEX IF NOT EXISTS dpcr_pending_doctor_uidx
  ON public.doctor_profile_change_requests (doctor_id)
  WHERE status = 'pending';

-- Route all mutations on change requests & unavailability through hardened RPCs
REVOKE INSERT, UPDATE, DELETE ON public.doctor_profile_change_requests FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.doctor_unavailability FROM anon, authenticated;
GRANT SELECT ON public.doctor_profile_change_requests TO authenticated;
GRANT SELECT ON public.doctor_unavailability TO authenticated;

-- 3. Doctor Profile RPCs
CREATE OR REPLACE FUNCTION public.get_my_doctor_profile()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_doc public.doctors%ROWTYPE;
  v_dept_name text;
  v_hs public.hospital_settings%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR NOT v_profile.is_active OR v_profile.role <> 'doctor' THEN
    RAISE EXCEPTION 'FORBIDDEN: Active doctor account required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_doc FROM public.doctors WHERE profile_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Doctor profile not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT name INTO v_dept_name FROM public.departments WHERE id = v_doc.department_id;
  SELECT * INTO v_hs FROM public.hospital_settings WHERE id = 1;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_doc.id,
    'profile_id', v_doc.profile_id,
    'doctor_code', v_doc.doctor_code,
    'full_name', v_profile.full_name,
    'email', v_profile.email,
    'phone', v_profile.phone,
    'department_id', v_doc.department_id,
    'department_name', v_dept_name,
    'specialty', v_doc.specialty,
    'qualifications', v_doc.qualifications,
    'license_number', v_doc.license_number,
    'experience_years', v_doc.experience_years,
    'bio', v_doc.bio,
    'profile_photo_path', v_doc.profile_photo_path,
    'offered_durations_minutes', v_doc.offered_durations_minutes,
    'buffer_minutes', v_doc.buffer_minutes,
    'status', v_doc.status,
    'accepts_bookings', v_doc.accepts_bookings,
    'hospital_timezone', v_hs.timezone,
    'open_days_of_week', v_hs.open_days_of_week,
    'operating_start_time', v_hs.operating_start_time,
    'operating_end_time', v_hs.operating_end_time,
    'slot_grid_minutes', v_hs.slot_grid_minutes,
    'default_buffer_minutes', v_hs.default_buffer_minutes
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.update_my_doctor_profile(
  p_phone text,
  p_bio text DEFAULT NULL,
  p_experience_years integer DEFAULT NULL,
  p_offered_durations_minutes integer[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_doc public.doctors%ROWTYPE;
  v_phone text := pg_catalog.btrim(COALESCE(p_phone, ''));
  v_bio text := NULLIF(pg_catalog.btrim(p_bio), '');
  v_exp integer;
  v_durations integer[];
  v_changed text[] := ARRAY[]::text[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR NOT v_profile.is_active OR v_profile.role <> 'doctor' THEN
    RAISE EXCEPTION 'FORBIDDEN: Active doctor account required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_doc FROM public.doctors WHERE profile_id = v_uid FOR UPDATE;
  IF NOT FOUND OR v_doc.status <> 'active' THEN
    RAISE EXCEPTION 'FORBIDDEN: Active doctor profile required.' USING ERRCODE = '42501';
  END IF;

  IF v_phone !~ '^[+\d][\d\s()-]{6,19}$' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Enter a valid contact phone number.' USING ERRCODE = '22023';
  END IF;

  IF v_bio IS NOT NULL AND pg_catalog.length(v_bio) > 2000 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Bio must be 2000 characters or fewer.' USING ERRCODE = '22023';
  END IF;

  v_exp := COALESCE(p_experience_years, v_doc.experience_years);
  IF v_exp < 0 OR v_exp > 70 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Experience years must be between 0 and 70.' USING ERRCODE = '22023';
  END IF;

  v_durations := COALESCE(p_offered_durations_minutes, v_doc.offered_durations_minutes);
  IF v_durations IS NULL OR cardinality(v_durations) < 1 OR NOT (v_durations <@ ARRAY[15, 30, 60]::integer[]) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Select at least one valid appointment duration (15, 30, or 60 minutes).'
      USING ERRCODE = '22023';
  END IF;

  IF v_profile.phone IS DISTINCT FROM v_phone THEN v_changed := array_append(v_changed, 'phone'); END IF;
  IF v_doc.bio IS DISTINCT FROM v_bio THEN v_changed := array_append(v_changed, 'bio'); END IF;
  IF v_doc.experience_years IS DISTINCT FROM v_exp THEN v_changed := array_append(v_changed, 'experience_years'); END IF;
  IF v_doc.offered_durations_minutes IS DISTINCT FROM v_durations THEN v_changed := array_append(v_changed, 'offered_durations_minutes'); END IF;

  UPDATE public.profiles SET phone = v_phone WHERE id = v_uid;

  UPDATE public.doctors
  SET
    bio = v_bio,
    experience_years = v_exp,
    offered_durations_minutes = v_durations
  WHERE id = v_doc.id;

  IF cardinality(v_changed) > 0 THEN
    PERFORM private.write_audit_log(
      v_uid, 'doctor', 'doctor.profile_updated', 'doctor', v_doc.id, NULL,
      'Updated doctor profile details for ' || v_doc.doctor_code,
      pg_catalog.jsonb_build_object('changed_fields', v_changed)
    );
  END IF;

  RETURN public.get_my_doctor_profile();
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_doctor_profile_change_request(
  p_proposed_license_number text DEFAULT NULL,
  p_proposed_qualifications text DEFAULT NULL,
  p_proposed_specialty text DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS public.doctor_profile_change_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_doc public.doctors%ROWTYPE;
  v_lic text := NULLIF(pg_catalog.upper(pg_catalog.regexp_replace(pg_catalog.btrim(COALESCE(p_proposed_license_number, '')), '\s+', ' ', 'g')), '');
  v_qual text := NULLIF(pg_catalog.btrim(COALESCE(p_proposed_qualifications, '')), '');
  v_spec text := NULLIF(pg_catalog.btrim(COALESCE(p_proposed_specialty, '')), '');
  v_reason text := pg_catalog.btrim(COALESCE(p_reason, ''));
  v_req public.doctor_profile_change_requests%ROWTYPE;
  v_fields text[] := ARRAY[]::text[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR NOT v_profile.is_active OR v_profile.role <> 'doctor' THEN
    RAISE EXCEPTION 'FORBIDDEN: Active doctor account required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_doc FROM public.doctors WHERE profile_id = v_uid FOR UPDATE;
  IF NOT FOUND OR v_doc.status <> 'active' THEN
    RAISE EXCEPTION 'FORBIDDEN: Active doctor profile required.' USING ERRCODE = '42501';
  END IF;

  -- Ignore values identical to current record
  IF v_lic = pg_catalog.upper(pg_catalog.btrim(v_doc.license_number)) THEN v_lic := NULL; END IF;
  IF v_qual = pg_catalog.btrim(v_doc.qualifications) THEN v_qual := NULL; END IF;
  IF v_spec = pg_catalog.btrim(v_doc.specialty) THEN v_spec := NULL; END IF;

  IF v_lic IS NULL AND v_qual IS NULL AND v_spec IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Propose at least one changed credential field.'
      USING ERRCODE = '22023';
  END IF;

  IF v_lic IS NOT NULL THEN
    IF pg_catalog.length(v_lic) < 3 OR pg_catalog.length(v_lic) > 80 THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: Medical registration number must be 3 to 80 characters.' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.doctors AS d
      WHERE d.id <> v_doc.id
        AND pg_catalog.upper(pg_catalog.btrim(d.license_number)) = v_lic
    ) THEN
      RAISE EXCEPTION 'CONFLICT: That registration number is already associated with another doctor record.'
        USING ERRCODE = '23505';
    END IF;
    v_fields := array_append(v_fields, 'license_number');
  END IF;
  IF v_qual IS NOT NULL THEN v_fields := array_append(v_fields, 'qualifications'); END IF;
  IF v_spec IS NOT NULL THEN v_fields := array_append(v_fields, 'specialty'); END IF;

  IF pg_catalog.length(v_reason) < 5 OR pg_catalog.length(v_reason) > 1000 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Provide a reason (5 to 1000 characters).' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.doctor_profile_change_requests AS r
    WHERE r.doctor_id = v_doc.id AND r.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'DUPLICATE_REQUEST: You already have a pending credential change request.'
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.doctor_profile_change_requests (
    doctor_id,
    requested_by,
    proposed_license_number,
    proposed_qualifications,
    proposed_specialty,
    reason,
    status
  )
  VALUES (
    v_doc.id,
    v_uid,
    v_lic,
    v_qual,
    v_spec,
    v_reason,
    'pending'
  )
  RETURNING * INTO v_req;

  PERFORM private.write_audit_log(
    v_uid, 'doctor', 'doctor.profile_change_requested', 'doctor_profile_change_request', v_req.id, NULL,
    'Submitted sensitive doctor profile change request for ' || v_doc.doctor_code,
    pg_catalog.jsonb_build_object('request_id', v_req.id, 'fields', v_fields)
  );

  RETURN v_req;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_doctor_profile_change_requests(
  p_status text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  doctor_id uuid,
  doctor_code text,
  doctor_name text,
  current_license_number text,
  current_qualifications text,
  current_specialty text,
  proposed_license_number text,
  proposed_qualifications text,
  proposed_specialty text,
  reason text,
  status text,
  requested_by uuid,
  reviewed_by uuid,
  reviewer_name text,
  reviewed_at timestamptz,
  review_notes text,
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
  v_status text := NULLIF(pg_catalog.btrim(COALESCE(p_status, '')), '');
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  IF v_role NOT IN ('admin', 'doctor') THEN
    RAISE EXCEPTION 'FORBIDDEN: Only Admin or the requesting Doctor may view credential change requests.'
      USING ERRCODE = '42501';
  END IF;

  IF v_status IS NOT NULL AND v_status NOT IN ('pending', 'approved', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Invalid status filter.' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    r.id,
    r.doctor_id,
    d.doctor_code,
    pr.full_name AS doctor_name,
    d.license_number AS current_license_number,
    d.qualifications AS current_qualifications,
    d.specialty AS current_specialty,
    r.proposed_license_number,
    r.proposed_qualifications,
    r.proposed_specialty,
    r.reason,
    r.status,
    r.requested_by,
    r.reviewed_by,
    rev.full_name AS reviewer_name,
    r.reviewed_at,
    r.review_notes,
    r.created_at
  FROM public.doctor_profile_change_requests AS r
  JOIN public.doctors AS d ON d.id = r.doctor_id
  JOIN public.profiles AS pr ON pr.id = d.profile_id
  LEFT JOIN public.profiles AS rev ON rev.id = r.reviewed_by
  WHERE (v_role = 'admin' OR r.doctor_id = v_doc_id)
    AND (v_status IS NULL OR r.status = v_status)
  ORDER BY
    CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END,
    r.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_doctor_profile_change_request(
  p_request_id uuid,
  p_decision text,
  p_review_notes text DEFAULT NULL
)
RETURNS public.doctor_profile_change_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_admin public.profiles%ROWTYPE;
  v_decision text := pg_catalog.btrim(COALESCE(p_decision, ''));
  v_notes text := NULLIF(pg_catalog.btrim(p_review_notes), '');
  v_doc_id uuid;
  v_doc public.doctors%ROWTYPE;
  v_doc_email text;
  v_req public.doctor_profile_change_requests%ROWTYPE;
  v_action text;
  v_tpl text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_admin FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR NOT v_admin.is_active OR v_admin.role <> 'admin' THEN
    RAISE EXCEPTION 'FORBIDDEN: Only active Admin staff may review doctor credential changes.'
      USING ERRCODE = '42501';
  END IF;

  IF v_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Decision must be approved or rejected.' USING ERRCODE = '22023';
  END IF;

  IF v_decision = 'rejected' AND (v_notes IS NULL OR pg_catalog.length(v_notes) < 5) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Rejection requires a meaningful comment (at least 5 characters).'
      USING ERRCODE = '22023';
  END IF;

  SELECT r.doctor_id INTO v_doc_id
  FROM public.doctor_profile_change_requests AS r
  WHERE r.id = p_request_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Change request not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Global lock hierarchy: doctor -> request
  SELECT * INTO v_doc FROM public.doctors WHERE id = v_doc_id FOR UPDATE;
  SELECT * INTO v_req FROM public.doctor_profile_change_requests WHERE id = p_request_id FOR UPDATE;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'ALREADY_REVIEWED: This credential change request has already been reviewed.'
      USING ERRCODE = '22023';
  END IF;

  IF v_req.requested_by = v_uid THEN
    RAISE EXCEPTION 'FORBIDDEN: Doctors cannot review their own credential change requests.'
      USING ERRCODE = '42501';
  END IF;

  IF v_decision = 'approved' THEN
    IF v_req.proposed_license_number IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.doctors AS d
      WHERE d.id <> v_doc.id
        AND pg_catalog.upper(pg_catalog.btrim(d.license_number)) = pg_catalog.upper(pg_catalog.btrim(v_req.proposed_license_number))
    ) THEN
      RAISE EXCEPTION 'CONFLICT: Proposed medical registration number already belongs to another doctor.'
        USING ERRCODE = '23505';
    END IF;

    UPDATE public.doctors
    SET
      license_number = COALESCE(v_req.proposed_license_number, license_number),
      qualifications = COALESCE(v_req.proposed_qualifications, qualifications),
      specialty = COALESCE(v_req.proposed_specialty, specialty)
    WHERE id = v_doc.id;

    v_action := 'doctor.profile_change_approved';
    v_tpl := 'doctor_profile_change_approved';
  ELSE
    v_action := 'doctor.profile_change_rejected';
    v_tpl := 'doctor_profile_change_rejected';
  END IF;

  UPDATE public.doctor_profile_change_requests
  SET
    status = v_decision,
    reviewed_by = v_uid,
    reviewed_at = pg_catalog.now(),
    review_notes = v_notes
  WHERE id = v_req.id
  RETURNING * INTO v_req;

  PERFORM private.write_audit_log(
    v_uid, 'admin', v_action, 'doctor_profile_change_request', v_req.id, NULL,
    pg_catalog.initcap(v_decision) || ' doctor credential change request for ' || v_doc.doctor_code,
    pg_catalog.jsonb_build_object('request_id', v_req.id, 'doctor_id', v_doc.id, 'decision', v_decision)
  );

  SELECT email INTO v_doc_email FROM public.profiles WHERE id = v_doc.profile_id;
  IF v_doc_email IS NOT NULL THEN
    INSERT INTO public.notifications (
      idempotency_key, channel, template_key, recipient_email, recipient_profile_id, payload, scheduled_for
    )
    VALUES (
      'doc_change:' || v_req.id::text || ':' || v_decision,
      'email',
      v_tpl,
      pg_catalog.lower(v_doc_email),
      v_doc.profile_id,
      pg_catalog.jsonb_build_object(
        'request_id', v_req.id,
        'doctor_code', v_doc.doctor_code,
        'decision', v_decision,
        'review_notes', CASE WHEN v_decision = 'rejected' THEN v_notes ELSE NULL END
      ),
      pg_catalog.now()
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  RETURN v_req;
END;
$$;

-- 4. Doctor Recurring Schedule & Break RPCs (validated against hospital hours, grid, and C-05 confirmed appointments)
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
    IF p_doctor_id IS NOT NULL AND p_doctor_id <> v_target THEN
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
    IF p_doctor_id IS NOT NULL AND p_doctor_id <> v_target THEN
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

  -- Lock doctor row first (global lock hierarchy)
  SELECT * INTO v_doc FROM public.doctors WHERE id = v_target FOR UPDATE;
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

-- Extend existing update_doctor_schedule with slot-grid & open-day validation (preserves signature & C-05)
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

  PERFORM 1 FROM public.doctors WHERE id = v_sched.doctor_id FOR UPDATE;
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

-- 5. Leave & Unavailability RPCs (blocks new bookings, preserves confirmed appointments, creates resolution_tasks & notifications)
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

  -- Lock doctor row first to serialize against concurrent bookings
  IF v_target IS NOT NULL THEN
    PERFORM 1 FROM public.doctors WHERE id = v_target FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Doctor not found.' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  -- Prevent overlapping active leave/holiday entries in the same scope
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

  -- Preserve all affected confirmed appointments; flag, create resolution tasks, notify patients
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

    IF NOT EXISTS (
      SELECT 1 FROM public.resolution_tasks AS rt
      WHERE rt.appointment_id = v_appt.id
        AND rt.status IN ('open', 'proposal_pending_patient', 'rejected_needs_manual_assist')
    ) THEN
      INSERT INTO public.resolution_tasks (appointment_id, trigger_type, status)
      VALUES (v_appt.id, v_trigger_type, 'open');
    END IF;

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
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_doctor_leave(p_leave_id uuid)
RETURNS public.doctor_unavailability
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := private.current_user_role();
  v_leave public.doctor_unavailability%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_leave FROM public.doctor_unavailability WHERE id = p_leave_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Leave entry not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (private.is_admin() OR (v_leave.doctor_id IS NOT NULL AND v_leave.doctor_id = private.current_doctor_id())) THEN
    RAISE EXCEPTION 'FORBIDDEN: Not authorized to cancel this leave entry.' USING ERRCODE = '42501';
  END IF;

  IF v_leave.cancelled_at IS NOT NULL THEN
    RETURN v_leave;
  END IF;

  UPDATE public.doctor_unavailability SET cancelled_at = pg_catalog.now() WHERE id = p_leave_id RETURNING * INTO v_leave;

  PERFORM private.write_audit_log(
    v_uid, v_role, 'doctor.leave_cancelled', 'doctor_unavailability', v_leave.id, NULL,
    'Cancelled unavailability entry'
  );

  RETURN v_leave;
END;
$$;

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
    IF p_doctor_id IS NOT NULL AND p_doctor_id <> v_doc_id THEN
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

-- 6. Admin/Staff Resolution Tasks & Alternative Doctor Suggestions (does NOT auto-reassign)
CREATE OR REPLACE FUNCTION public.list_resolution_tasks(p_status text DEFAULT NULL)
RETURNS TABLE (
  id uuid,
  appointment_id uuid,
  appointment_code text,
  slot_start timestamptz,
  slot_end timestamptz,
  duration_minutes integer,
  patient_code text,
  doctor_id uuid,
  doctor_name text,
  department_id uuid,
  trigger_type text,
  status text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_staff() THEN
    RAISE EXCEPTION 'FORBIDDEN: Only Admin or Help Desk staff may view resolution tasks.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    rt.id,
    rt.appointment_id,
    a.appointment_code,
    a.slot_start,
    a.slot_end,
    a.duration_minutes,
    pt.patient_code,
    a.doctor_id,
    dpr.full_name AS doctor_name,
    a.department_id,
    rt.trigger_type,
    rt.status,
    rt.created_at
  FROM public.resolution_tasks AS rt
  JOIN public.appointments AS a ON a.id = rt.appointment_id
  JOIN public.patients AS pt ON pt.id = a.patient_id
  JOIN public.doctors AS d ON d.id = a.doctor_id
  JOIN public.profiles AS dpr ON dpr.id = d.profile_id
  WHERE (p_status IS NULL OR rt.status = p_status)
  ORDER BY rt.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_active_doctors_for_admin()
RETURNS TABLE (
  id uuid,
  doctor_code text,
  full_name text,
  department_name text,
  specialty text,
  qualifications text,
  status text,
  accepts_bookings boolean,
  offered_durations_minutes integer[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN: Only active Admin staff may list all doctors.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    d.id, d.doctor_code, pr.full_name, dept.name, d.specialty, d.qualifications, d.status, d.accepts_bookings, d.offered_durations_minutes
  FROM public.doctors AS d
  JOIN public.profiles AS pr ON pr.id = d.profile_id
  JOIN public.departments AS dept ON dept.id = d.department_id
  ORDER BY pr.full_name ASC;
END;
$$;

-- Explicit grants (zero anon access)
REVOKE ALL ON FUNCTION public.get_my_doctor_profile() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_my_doctor_profile(text, text, integer, integer[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_doctor_profile_change_request(text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_doctor_profile_change_requests(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_doctor_profile_change_request(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_doctor_schedules(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_doctor_schedule(smallint, time, time, uuid, date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_doctor_leave(timestamptz, timestamptz, text, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_doctor_leave(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_doctor_leaves(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_resolution_tasks(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_active_doctors_for_admin() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_my_doctor_profile() TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_my_doctor_profile(text, text, integer, integer[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_doctor_profile_change_request(text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_doctor_profile_change_requests(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_doctor_profile_change_request(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_doctor_schedules(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_doctor_schedule(smallint, time, time, uuid, date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_doctor_leave(timestamptz, timestamptz, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_doctor_leave(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_doctor_leaves(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_resolution_tasks(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_active_doctors_for_admin() TO authenticated;
