-- MediFlow Phase 6 Milestone 1 — Doctor Onboarding Applications, Admin Review & Idempotent Provisioning
-- Preserves separation between:
--   1. Application review state (status: pending, under_review, approved, rejected)
--   2. Trusted account provisioning state (provisioning_status: not_started, in_progress, provisioned, failed)
-- Security model:
--   - Public applicants submit via submit_doctor_application() RPC (no direct table access).
--   - Only active Admins may list or review applications (Help Desk, Doctors, Patients, anon denied).
--   - Only service_role (trusted provision-doctor Edge Function) may invoke provisioning RPCs.
--   - License numbers remain hidden from public_doctors_view (Decision 21).
--   - Aadhaar/PAN are NOT collected.

-- 1. Extend public.doctor_applications with explicit provisioning tracking & integrity constraints
ALTER TABLE public.doctor_applications
  ADD COLUMN IF NOT EXISTS provisioning_status text NOT NULL DEFAULT 'not_started'
    CHECK (provisioning_status IN ('not_started', 'in_progress', 'provisioned', 'failed')),
  ADD COLUMN IF NOT EXISTS provisioning_error text NULL,
  ADD COLUMN IF NOT EXISTS provisioning_attempts integer NOT NULL DEFAULT 0
    CHECK (provisioning_attempts >= 0),
  ADD COLUMN IF NOT EXISTS last_provisioning_attempt_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS provisioned_at timestamptz NULL;

ALTER TABLE public.doctor_applications
  DROP CONSTRAINT IF EXISTS doctor_app_provisioned_requires_doctor,
  ADD CONSTRAINT doctor_app_provisioned_requires_doctor
    CHECK (
      provisioning_status <> 'provisioned'
      OR (status = 'approved' AND created_doctor_id IS NOT NULL)
    );

ALTER TABLE public.doctor_applications
  DROP CONSTRAINT IF EXISTS doctor_app_review_metadata,
  ADD CONSTRAINT doctor_app_review_metadata
    CHECK (
      status IN ('pending', 'under_review')
      OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
    );

ALTER TABLE public.doctor_applications
  DROP CONSTRAINT IF EXISTS doctor_app_reject_reason,
  ADD CONSTRAINT doctor_app_reject_reason
    CHECK (
      status <> 'rejected'
      OR (rejection_reason IS NOT NULL AND pg_catalog.length(pg_catalog.btrim(rejection_reason)) >= 5)
    );

-- Prevent duplicate pending applications for the same normalized medical registration number
CREATE UNIQUE INDEX IF NOT EXISTS doctor_applications_pending_license_uidx
  ON public.doctor_applications (pg_catalog.upper(pg_catalog.btrim(license_number)))
  WHERE status IN ('pending', 'under_review');

-- 2. Private abuse-protection rate-limit log (NOT exposed via PostgREST)
CREATE TABLE IF NOT EXISTS private.doctor_application_rate_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS doctor_app_rate_limits_email_idx
  ON private.doctor_application_rate_limits (email_hash, created_at DESC);

CREATE INDEX IF NOT EXISTS doctor_app_rate_limits_created_idx
  ON private.doctor_application_rate_limits (created_at DESC);

REVOKE ALL ON private.doctor_application_rate_limits FROM PUBLIC, anon, authenticated;

-- 3. Public RPC: submit_doctor_application (anon + authenticated; zero read access to other applicants)
CREATE OR REPLACE FUNCTION public.submit_doctor_application(
  p_full_name text,
  p_applicant_email text,
  p_phone text,
  p_department_id uuid,
  p_specialty text,
  p_qualifications text,
  p_license_number text,
  p_experience_years integer,
  p_bio text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_name text := pg_catalog.btrim(COALESCE(p_full_name, ''));
  v_email text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_applicant_email, '')));
  v_phone text := pg_catalog.btrim(COALESCE(p_phone, ''));
  v_specialty text := pg_catalog.btrim(COALESCE(p_specialty, ''));
  v_qualifications text := pg_catalog.btrim(COALESCE(p_qualifications, ''));
  v_license text := pg_catalog.upper(pg_catalog.regexp_replace(pg_catalog.btrim(COALESCE(p_license_number, '')), '\s+', ' ', 'g'));
  v_bio text := NULLIF(pg_catalog.btrim(p_bio), '');
  v_email_hash text;
  v_email_recent integer;
  v_global_recent integer;
  v_app_id uuid;
  v_created_at timestamptz;
  v_actor_id uuid := auth.uid();
  v_actor_role text;
BEGIN
  -- Strict server-side input validation
  IF pg_catalog.length(v_name) < 2 OR pg_catalog.length(v_name) > 150 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Full name must be between 2 and 150 characters.'
      USING ERRCODE = '22023';
  END IF;

  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR pg_catalog.length(v_email) > 254 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Enter a valid email address.'
      USING ERRCODE = '22023';
  END IF;

  IF v_phone !~ '^[+\d][\d\s()-]{6,19}$' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Enter a valid mobile number.'
      USING ERRCODE = '22023';
  END IF;

  IF p_department_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.departments AS d WHERE d.id = p_department_id AND d.is_active = true
  ) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Select a valid active department.'
      USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.length(v_specialty) < 2 OR pg_catalog.length(v_specialty) > 120 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Specialization must be between 2 and 120 characters.'
      USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.length(v_qualifications) < 2 OR pg_catalog.length(v_qualifications) > 300 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Qualifications must be between 2 and 300 characters.'
      USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.length(v_license) < 3 OR pg_catalog.length(v_license) > 80 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Medical registration number must be between 3 and 80 characters.'
      USING ERRCODE = '22023';
  END IF;

  IF p_experience_years IS NULL OR p_experience_years < 0 OR p_experience_years > 70 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Years of experience must be between 0 and 70.'
      USING ERRCODE = '22023';
  END IF;

  IF v_bio IS NOT NULL AND pg_catalog.length(v_bio) > 2000 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Professional bio must be 2000 characters or fewer.'
      USING ERRCODE = '22023';
  END IF;

  -- DB-backed abuse protection (email hashed; no raw PII in rate-limit table)
  v_email_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_email, 'UTF8')), 'hex');

  SELECT pg_catalog.count(*) INTO v_email_recent
  FROM private.doctor_application_rate_limits AS rl
  WHERE rl.email_hash = v_email_hash
    AND rl.created_at >= pg_catalog.now() - interval '24 hours';

  IF v_email_recent >= 3 THEN
    RAISE EXCEPTION 'RATE_LIMITED: Too many applications submitted recently for this email address. Please try again later.'
      USING ERRCODE = '22023';
  END IF;

  SELECT pg_catalog.count(*) INTO v_global_recent
  FROM private.doctor_application_rate_limits AS rl
  WHERE rl.created_at >= pg_catalog.now() - interval '1 hour';

  IF v_global_recent >= 20 THEN
    RAISE EXCEPTION 'RATE_LIMITED: Application intake is temporarily busy. Please try again later.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO private.doctor_application_rate_limits (email_hash) VALUES (v_email_hash);

  -- Non-enumerating duplicate/conflict protection (never leaks existing applicant details)
  IF EXISTS (
    SELECT 1 FROM public.doctor_applications AS da
    WHERE da.status IN ('pending', 'under_review')
      AND (
        pg_catalog.lower(da.applicant_email) = v_email
        OR pg_catalog.upper(pg_catalog.btrim(da.license_number)) = v_license
      )
  ) OR EXISTS (
    SELECT 1 FROM public.doctors AS doc
    JOIN public.profiles AS pr ON pr.id = doc.profile_id
    WHERE pg_catalog.upper(pg_catalog.btrim(doc.license_number)) = v_license
       OR pg_catalog.lower(pr.email) = v_email
  ) THEN
    RAISE EXCEPTION 'DUPLICATE_APPLICATION: An application with these details cannot be submitted right now. If you already applied, please contact hospital administration.'
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.doctor_applications (
    applicant_email,
    full_name,
    phone,
    department_id,
    specialty,
    qualifications,
    license_number,
    experience_years,
    bio,
    status,
    provisioning_status
  )
  VALUES (
    v_email,
    v_name,
    v_phone,
    p_department_id,
    v_specialty,
    v_qualifications,
    v_license,
    p_experience_years,
    v_bio,
    'pending',
    'not_started'
  )
  RETURNING id, created_at INTO v_app_id, v_created_at;

  IF v_actor_id IS NOT NULL THEN
    SELECT p.role INTO v_actor_role FROM public.profiles AS p WHERE p.id = v_actor_id;
  END IF;

  -- Immutable audit event without raw email/phone/license PII in metadata
  PERFORM private.write_audit_log(
    v_actor_id,
    COALESCE(v_actor_role, 'anon'),
    'doctor_application.submitted',
    'doctor_application',
    v_app_id,
    NULL,
    'Doctor onboarding application submitted for review.',
    pg_catalog.jsonb_build_object(
      'application_id', v_app_id,
      'department_id', p_department_id
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'id', v_app_id,
    'status', 'pending',
    'submitted_at', v_created_at
  );
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'DUPLICATE_APPLICATION: An application with these details cannot be submitted right now. If you already applied, please contact hospital administration.'
      USING ERRCODE = '23505';
END;
$$;

REVOKE ALL ON FUNCTION public.submit_doctor_application(text, text, text, uuid, text, text, text, integer, text)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_doctor_application(text, text, text, uuid, text, text, text, integer, text)
  TO anon, authenticated;

-- 4. Admin-only queue RPC: list_doctor_applications(p_status)
CREATE OR REPLACE FUNCTION public.list_doctor_applications(
  p_status text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  applicant_email text,
  full_name text,
  phone text,
  department_id uuid,
  department_name text,
  specialty text,
  qualifications text,
  license_number text,
  experience_years integer,
  bio text,
  profile_photo_path text,
  credential_proof_paths text[],
  status text,
  reviewed_by uuid,
  reviewer_name text,
  reviewed_at timestamptz,
  review_notes text,
  rejection_reason text,
  created_doctor_id uuid,
  provisioning_status text,
  provisioning_error text,
  provisioning_attempts integer,
  provisioned_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_status text := NULLIF(pg_catalog.btrim(COALESCE(p_status, '')), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN: Only active Admin staff may access doctor applications.'
      USING ERRCODE = '42501';
  END IF;

  IF v_status IS NOT NULL AND v_status NOT IN ('pending', 'under_review', 'approved', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Invalid status filter.' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    da.id,
    da.applicant_email,
    da.full_name,
    da.phone,
    da.department_id,
    dept.name AS department_name,
    da.specialty,
    da.qualifications,
    da.license_number,
    da.experience_years,
    da.bio,
    da.profile_photo_path,
    da.credential_proof_paths,
    da.status,
    da.reviewed_by,
    rev.full_name AS reviewer_name,
    da.reviewed_at,
    da.review_notes,
    da.rejection_reason,
    da.created_doctor_id,
    da.provisioning_status,
    da.provisioning_error,
    da.provisioning_attempts,
    da.provisioned_at,
    da.created_at,
    da.updated_at
  FROM public.doctor_applications AS da
  LEFT JOIN public.departments AS dept ON dept.id = da.department_id
  LEFT JOIN public.profiles AS rev ON rev.id = da.reviewed_by
  WHERE (
    v_status IS NULL
    OR (v_status = 'pending' AND da.status IN ('pending', 'under_review'))
    OR da.status = v_status
  )
  ORDER BY
    CASE WHEN da.status IN ('pending', 'under_review') THEN 0 ELSE 1 END,
    da.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.list_doctor_applications(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_doctor_applications(text) TO authenticated;

-- 5. Admin-only atomic review RPC (approval does NOT auto-provision account; kept cleanly separate)
CREATE OR REPLACE FUNCTION public.review_doctor_application(
  p_application_id uuid,
  p_decision text,
  p_review_notes text DEFAULT NULL
)
RETURNS public.doctor_applications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_admin public.profiles%ROWTYPE;
  v_decision text := pg_catalog.btrim(COALESCE(p_decision, ''));
  v_notes text := NULLIF(pg_catalog.btrim(p_review_notes), '');
  v_app public.doctor_applications%ROWTYPE;
  v_audit_action text;
  v_template_key text;
  v_message text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_admin FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR NOT v_admin.is_active OR v_admin.role <> 'admin' THEN
    RAISE EXCEPTION 'FORBIDDEN: Only active Admin staff may review doctor applications.'
      USING ERRCODE = '42501';
  END IF;

  IF p_application_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Application ID is required.' USING ERRCODE = '22023';
  END IF;

  IF v_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Decision must be approved or rejected.' USING ERRCODE = '22023';
  END IF;

  IF v_decision = 'rejected' AND (v_notes IS NULL OR pg_catalog.length(v_notes) < 5) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Rejection requires a meaningful review reason (at least 5 characters).'
      USING ERRCODE = '22023';
  END IF;

  IF v_notes IS NOT NULL AND pg_catalog.length(v_notes) > 1000 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Review notes must be 1000 characters or fewer.'
      USING ERRCODE = '22023';
  END IF;

  -- Serialize concurrent reviews on the same application row
  SELECT * INTO v_app
  FROM public.doctor_applications AS da
  WHERE da.id = p_application_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Doctor application not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_app.status NOT IN ('pending', 'under_review') THEN
    RAISE EXCEPTION 'ALREADY_REVIEWED: This application has already been reviewed.'
      USING ERRCODE = '22023';
  END IF;

  -- Prevent applicants from approving or rejecting their own applications
  IF pg_catalog.lower(v_admin.email) = pg_catalog.lower(v_app.applicant_email) THEN
    RAISE EXCEPTION 'FORBIDDEN: Applicants cannot review their own application.'
      USING ERRCODE = '42501';
  END IF;

  IF v_decision = 'approved' THEN
    IF v_app.department_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.departments AS d WHERE d.id = v_app.department_id AND d.is_active = true
    ) THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: Application must reference an active department before approval.'
        USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.doctors AS doc
      WHERE pg_catalog.upper(pg_catalog.btrim(doc.license_number)) = pg_catalog.upper(pg_catalog.btrim(v_app.license_number))
    ) THEN
      RAISE EXCEPTION 'CONFLICT: A doctor record with this registration number already exists.'
        USING ERRCODE = '23505';
    END IF;

    UPDATE public.doctor_applications
    SET
      status = 'approved',
      reviewed_by = v_uid,
      reviewed_at = pg_catalog.now(),
      review_notes = v_notes,
      rejection_reason = NULL,
      provisioning_status = 'not_started'
    WHERE id = v_app.id
    RETURNING * INTO v_app;

    v_audit_action := 'doctor_application.approved';
    v_template_key := 'doctor_application_approved';
    v_message := 'Your MediFlow doctor onboarding application has been approved. Hospital administration will complete account provisioning next.';
  ELSE
    UPDATE public.doctor_applications
    SET
      status = 'rejected',
      reviewed_by = v_uid,
      reviewed_at = pg_catalog.now(),
      review_notes = v_notes,
      rejection_reason = v_notes,
      provisioning_status = 'not_started'
    WHERE id = v_app.id
    RETURNING * INTO v_app;

    v_audit_action := 'doctor_application.rejected';
    v_template_key := 'doctor_application_rejected';
    v_message := 'Your MediFlow doctor onboarding application was not approved at this time.';
  END IF;

  -- Append-only audit log without raw email/phone/license PII in metadata
  PERFORM private.write_audit_log(
    v_uid,
    'admin',
    v_audit_action,
    'doctor_application',
    v_app.id,
    NULL,
    CASE
      WHEN v_decision = 'approved' THEN 'Approved doctor onboarding application.'
      ELSE 'Rejected doctor onboarding application.'
    END,
    pg_catalog.jsonb_build_object(
      'application_id', v_app.id,
      'decision', v_decision,
      'department_id', v_app.department_id
    )
  );

  -- Queue transactional email notification via existing outbox
  INSERT INTO public.notifications (
    idempotency_key,
    channel,
    template_key,
    recipient_email,
    payload,
    scheduled_for
  )
  VALUES (
    'doctor_app:' || v_app.id::text || ':' || v_decision,
    'email',
    v_template_key,
    pg_catalog.lower(v_app.applicant_email),
    pg_catalog.jsonb_build_object(
      'application_id', v_app.id,
      'decision', v_decision,
      'message', v_message,
      'review_reason', CASE WHEN v_decision = 'rejected' THEN v_notes ELSE NULL END,
      'contact_instructions', 'If you have questions, please contact MediFlow hospital administration.'
    ),
    pg_catalog.now()
  )
  ON CONFLICT (idempotency_key) DO NOTHING;

  RETURN v_app;
END;
$$;

REVOKE ALL ON FUNCTION public.review_doctor_application(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_doctor_application(uuid, text, text) TO authenticated;

-- 6. SERVICE_ROLE-ONLY Idempotent Provisioning RPCs (invoked exclusively by trusted Edge Function)

CREATE OR REPLACE FUNCTION public.begin_doctor_provisioning(
  p_application_id uuid,
  p_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin public.profiles%ROWTYPE;
  v_app public.doctor_applications%ROWTYPE;
BEGIN
  SELECT * INTO v_admin FROM public.profiles WHERE id = p_admin_id;
  IF NOT FOUND OR NOT v_admin.is_active OR v_admin.role <> 'admin' THEN
    RAISE EXCEPTION 'FORBIDDEN: Only active Admin staff may provision doctors.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_app
  FROM public.doctor_applications AS da
  WHERE da.id = p_application_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Doctor application not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_app.status <> 'approved' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Only approved applications may be provisioned.'
      USING ERRCODE = '22023';
  END IF;

  -- Idempotent short-circuit if already provisioned
  IF v_app.provisioning_status = 'provisioned' AND v_app.created_doctor_id IS NOT NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'state', 'already_provisioned',
      'doctor_id', v_app.created_doctor_id,
      'applicant_email', v_app.applicant_email,
      'full_name', v_app.full_name
    );
  END IF;

  -- Prevent concurrent overlapping provisioning attempts within 5 minutes
  IF v_app.provisioning_status = 'in_progress'
     AND v_app.last_provisioning_attempt_at IS NOT NULL
     AND v_app.last_provisioning_attempt_at > pg_catalog.now() - interval '5 minutes' THEN
    RAISE EXCEPTION 'PROVISIONING_IN_PROGRESS: Account provisioning is already in progress for this application.'
      USING ERRCODE = '40001';
  END IF;

  UPDATE public.doctor_applications
  SET
    provisioning_status = 'in_progress',
    provisioning_attempts = provisioning_attempts + 1,
    last_provisioning_attempt_at = pg_catalog.now(),
    provisioning_error = NULL
  WHERE id = v_app.id
  RETURNING * INTO v_app;

  RETURN pg_catalog.jsonb_build_object(
    'state', 'ready',
    'application_id', v_app.id,
    'applicant_email', v_app.applicant_email,
    'full_name', v_app.full_name,
    'phone', v_app.phone,
    'attempt', v_app.provisioning_attempts
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_doctor_provisioning(
  p_application_id uuid,
  p_auth_user_id uuid,
  p_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin public.profiles%ROWTYPE;
  v_app public.doctor_applications%ROWTYPE;
  v_existing_doc public.doctors%ROWTYPE;
  v_new_doc public.doctors%ROWTYPE;
BEGIN
  SELECT * INTO v_admin FROM public.profiles WHERE id = p_admin_id;
  IF NOT FOUND OR NOT v_admin.is_active OR v_admin.role <> 'admin' THEN
    RAISE EXCEPTION 'FORBIDDEN: Only active Admin staff may provision doctors.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_app
  FROM public.doctor_applications AS da
  WHERE da.id = p_application_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Doctor application not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_app.status <> 'approved' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Only approved applications may be provisioned.'
      USING ERRCODE = '22023';
  END IF;

  -- Idempotent return when already provisioned
  IF v_app.provisioning_status = 'provisioned' AND v_app.created_doctor_id IS NOT NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'doctor_id', v_app.created_doctor_id,
      'provisioning_status', 'provisioned',
      'idempotent_replay', true
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.users AS u WHERE u.id = p_auth_user_id) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Auth user does not exist.' USING ERRCODE = '22023';
  END IF;

  -- Promote profile strictly from trusted server-side provisioning flow
  UPDATE public.profiles
  SET
    role = 'doctor',
    full_name = v_app.full_name,
    phone = v_app.phone,
    is_active = true
  WHERE id = p_auth_user_id;

  -- Check if a doctor row already exists for this profile (idempotent retry protection)
  SELECT * INTO v_existing_doc
  FROM public.doctors AS d
  WHERE d.profile_id = p_auth_user_id;

  IF FOUND THEN
    v_new_doc := v_existing_doc;
  ELSE
    INSERT INTO public.doctors (
      profile_id,
      department_id,
      specialty,
      qualifications,
      license_number,
      experience_years,
      bio,
      profile_photo_path,
      status,
      accepts_bookings
    )
    VALUES (
      p_auth_user_id,
      v_app.department_id,
      v_app.specialty,
      v_app.qualifications,
      pg_catalog.upper(pg_catalog.btrim(v_app.license_number)),
      v_app.experience_years,
      v_app.bio,
      v_app.profile_photo_path,
      'active',
      true
    )
    RETURNING * INTO v_new_doc;
  END IF;

  UPDATE public.doctor_applications
  SET
    provisioning_status = 'provisioned',
    created_doctor_id = v_new_doc.id,
    provisioned_at = pg_catalog.now(),
    provisioning_error = NULL
  WHERE id = v_app.id;

  PERFORM private.write_audit_log(
    p_admin_id,
    'admin',
    'doctor_application.provisioned',
    'doctor_application',
    v_app.id,
    NULL,
    'Provisioned doctor account ' || v_new_doc.doctor_code || ' from approved application.',
    pg_catalog.jsonb_build_object(
      'application_id', v_app.id,
      'doctor_id', v_new_doc.id,
      'doctor_code', v_new_doc.doctor_code
    )
  );

  INSERT INTO public.notifications (
    idempotency_key,
    channel,
    template_key,
    recipient_email,
    recipient_profile_id,
    payload,
    scheduled_for
  )
  VALUES (
    'doctor_app:' || v_app.id::text || ':provisioned',
    'email',
    'doctor_account_provisioned',
    pg_catalog.lower(v_app.applicant_email),
    p_auth_user_id,
    pg_catalog.jsonb_build_object(
      'application_id', v_app.id,
      'doctor_code', v_new_doc.doctor_code,
      'message', 'Your MediFlow Doctor Portal account is ready. Use your invitation email link to set your password and sign in.'
    ),
    pg_catalog.now()
  )
  ON CONFLICT (idempotency_key) DO NOTHING;

  RETURN pg_catalog.jsonb_build_object(
    'doctor_id', v_new_doc.id,
    'doctor_code', v_new_doc.doctor_code,
    'provisioning_status', 'provisioned',
    'idempotent_replay', false
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_doctor_provisioning(
  p_application_id uuid,
  p_admin_id uuid,
  p_error_summary text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_err text := pg_catalog.left(COALESCE(NULLIF(pg_catalog.btrim(p_error_summary), ''), 'Provisioning failed'), 300);
BEGIN
  UPDATE public.doctor_applications
  SET
    provisioning_status = 'failed',
    provisioning_error = v_err
  WHERE id = p_application_id
    AND status = 'approved'
    AND provisioning_status <> 'provisioned';

  IF FOUND THEN
    PERFORM private.write_audit_log(
      p_admin_id,
      'admin',
      'doctor_application.provisioning_failed',
      'doctor_application',
      p_application_id,
      NULL,
      'Doctor account provisioning attempt failed and can be retried.',
      pg_catalog.jsonb_build_object('application_id', p_application_id)
    );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.find_auth_user_id_by_email(p_email text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.id
  FROM auth.users AS u
  WHERE pg_catalog.lower(u.email) = pg_catalog.lower(pg_catalog.btrim(p_email))
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.begin_doctor_provisioning(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_doctor_provisioning(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fail_doctor_provisioning(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.find_auth_user_id_by_email(text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.begin_doctor_provisioning(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_doctor_provisioning(uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_doctor_provisioning(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.find_auth_user_id_by_email(text) TO service_role;
