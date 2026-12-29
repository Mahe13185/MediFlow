-- MediFlow Phase 4 Milestone 1 — Authentication & Patient Registration Support
-- Adds:
--   1. Automatic atomic creation of self patient record (with DB-generated MF-YYYY-000001)
--      when valid required registration metadata is supplied during Supabase Auth signup.
--      Still ALWAYS forces role = 'patient', ignoring any spoofed role in raw_user_meta_data.
--   2. Idempotent RPC public.complete_patient_registration(...) for authenticated patients
--      whose self patient record has not yet been created.
--   3. Safe RPC public.get_my_account_context() returning the caller's own authoritative
--      role, account active status, email verification state, and doctor/patient status
--      so the UI can block deactivated/pending/rejected accounts without weakening RLS.

-- 1. Extend handle_new_auth_user() to safely initialize self patient row when DOB + mobile are supplied
CREATE OR REPLACE FUNCTION private.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_full_name text;
  v_phone text;
  v_dob_text text;
  v_dob date;
  v_patient_id uuid;
  v_meta jsonb := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
BEGIN
  v_full_name := COALESCE(NULLIF(pg_catalog.btrim(v_meta ->> 'full_name'), ''), 'New User');
  v_phone := NULLIF(pg_catalog.btrim(v_meta ->> 'phone'), '');

  -- Always force role = 'patient' — NEVER trust raw_user_meta_data->>'role' (ADR-07)
  INSERT INTO public.profiles (
    id,
    role,
    email,
    full_name,
    phone,
    is_active,
    email_verified_at
  )
  VALUES (
    NEW.id,
    'patient',
    pg_catalog.lower(COALESCE(NEW.email, '')),
    v_full_name,
    v_phone,
    true,
    NEW.email_confirmed_at
  );

  -- Create independent self patient record atomically when required identity fields are present
  v_dob_text := NULLIF(pg_catalog.btrim(v_meta ->> 'date_of_birth'), '');
  IF v_dob_text IS NOT NULL AND v_phone IS NOT NULL AND NEW.email IS NOT NULL THEN
    -- Validate ISO date format safely
    IF v_dob_text !~ '^\d{4}-\d{2}-\d{2}$' THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: Invalid date of birth format (expected YYYY-MM-DD).'
        USING ERRCODE = '22023';
    END IF;
    v_dob := v_dob_text::date;
    IF v_dob > CURRENT_DATE THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: Date of birth cannot be in the future.'
        USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.patients (
      full_legal_name,
      date_of_birth,
      email,
      mobile_number,
      gender,
      blood_group,
      address_line1,
      address_line2,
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
      v_full_name,
      v_dob,
      pg_catalog.lower(NEW.email),
      v_phone,
      NULLIF(pg_catalog.btrim(v_meta ->> 'gender'), ''),
      NULLIF(pg_catalog.btrim(v_meta ->> 'blood_group'), ''),
      NULLIF(pg_catalog.btrim(v_meta ->> 'address_line1'), ''),
      NULLIF(pg_catalog.btrim(v_meta ->> 'address_line2'), ''),
      NULLIF(pg_catalog.btrim(v_meta ->> 'city'), ''),
      NULLIF(pg_catalog.btrim(v_meta ->> 'state'), ''),
      NULLIF(pg_catalog.btrim(v_meta ->> 'postal_code'), ''),
      NULLIF(pg_catalog.btrim(v_meta ->> 'emergency_contact_name'), ''),
      NULLIF(pg_catalog.btrim(v_meta ->> 'emergency_contact_phone'), ''),
      true,
      true,
      NEW.id
    )
    RETURNING id INTO v_patient_id;

    INSERT INTO public.patient_account_access (
      profile_id,
      patient_id,
      relationship,
      authorization_type,
      is_primary,
      can_book,
      can_view_records,
      can_manage_documents,
      status,
      granted_by
    )
    VALUES (
      NEW.id,
      v_patient_id,
      'self',
      'self',
      true,
      true,
      true,
      true,
      'active',
      NEW.id
    );
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.handle_new_auth_user() FROM PUBLIC, anon, authenticated;

-- 2. Idempotent patient self-profile completion RPC (if signup occurred without DOB/mobile)
CREATE OR REPLACE FUNCTION public.complete_patient_registration(
  p_full_legal_name text,
  p_date_of_birth date,
  p_mobile_number text,
  p_gender text DEFAULT NULL,
  p_blood_group text DEFAULT NULL,
  p_address_line1 text DEFAULT NULL,
  p_address_line2 text DEFAULT NULL,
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
  v_profile public.profiles%ROWTYPE;
  v_patient public.patients%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  -- Serialize per user to prevent duplicate self patient rows under concurrent calls
  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND OR NOT v_profile.is_active THEN
    RAISE EXCEPTION 'ACCOUNT_DEACTIVATED: Account is inactive.' USING ERRCODE = '42501';
  END IF;
  IF v_profile.role <> 'patient' THEN
    RAISE EXCEPTION 'FORBIDDEN: Only patient accounts may complete self-registration.'
      USING ERRCODE = '42501';
  END IF;

  -- Return existing self patient row if already linked (idempotent)
  SELECT pt.* INTO v_patient
  FROM public.patient_account_access AS paa
  JOIN public.patients AS pt ON pt.id = paa.patient_id
  WHERE paa.profile_id = v_uid
    AND paa.relationship = 'self'
    AND paa.status = 'active'
  LIMIT 1;

  IF FOUND THEN
    RETURN v_patient;
  END IF;

  IF p_full_legal_name IS NULL OR pg_catalog.length(pg_catalog.btrim(p_full_legal_name)) = 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Full legal name is required.' USING ERRCODE = '22023';
  END IF;
  IF p_date_of_birth IS NULL OR p_date_of_birth > CURRENT_DATE THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Valid date of birth is required.' USING ERRCODE = '22023';
  END IF;
  IF p_mobile_number IS NULL OR pg_catalog.length(pg_catalog.btrim(p_mobile_number)) = 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Mobile number is required.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.patients (
    full_legal_name,
    date_of_birth,
    email,
    mobile_number,
    gender,
    blood_group,
    address_line1,
    address_line2,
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
    pg_catalog.btrim(p_full_legal_name),
    p_date_of_birth,
    v_profile.email,
    pg_catalog.btrim(p_mobile_number),
    NULLIF(pg_catalog.btrim(p_gender), ''),
    NULLIF(pg_catalog.btrim(p_blood_group), ''),
    NULLIF(pg_catalog.btrim(p_address_line1), ''),
    NULLIF(pg_catalog.btrim(p_address_line2), ''),
    NULLIF(pg_catalog.btrim(p_city), ''),
    NULLIF(pg_catalog.btrim(p_state), ''),
    NULLIF(pg_catalog.btrim(p_postal_code), ''),
    NULLIF(pg_catalog.btrim(p_emergency_contact_name), ''),
    NULLIF(pg_catalog.btrim(p_emergency_contact_phone), ''),
    (v_profile.email IS NOT NULL),
    true,
    v_uid
  )
  RETURNING * INTO v_patient;

  INSERT INTO public.patient_account_access (
    profile_id,
    patient_id,
    relationship,
    authorization_type,
    is_primary,
    can_book,
    can_view_records,
    can_manage_documents,
    status,
    granted_by
  )
  VALUES (
    v_uid,
    v_patient.id,
    'self',
    'self',
    true,
    true,
    true,
    true,
    'active',
    v_uid
  );

  PERFORM private.write_audit_log(
    v_uid, 'patient', 'patient.registered', 'patient', v_patient.id, v_patient.id,
    'Completed patient registration ' || v_patient.patient_code
  );

  RETURN v_patient;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_patient_registration(
  text, date, text, text, text, text, text, text, text, text, text, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_patient_registration(
  text, date, text, text, text, text, text, text, text, text, text, text
) TO authenticated;

-- 3. Authoritative own-account context RPC (never exposes other users' records)
CREATE OR REPLACE FUNCTION public.get_my_account_context()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_email_confirmed_at timestamptz;
  v_doc record;
  v_pat record;
  v_app_status text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT u.email_confirmed_at INTO v_email_confirmed_at
  FROM auth.users AS u
  WHERE u.id = v_uid;

  SELECT d.id, d.status, d.accepts_bookings
  INTO v_doc
  FROM public.doctors AS d
  WHERE d.profile_id = v_uid
  LIMIT 1;

  SELECT pt.id, pt.patient_code, pt.is_active
  INTO v_pat
  FROM public.patient_account_access AS paa
  JOIN public.patients AS pt ON pt.id = paa.patient_id
  WHERE paa.profile_id = v_uid
    AND paa.relationship = 'self'
    AND paa.status = 'active'
  LIMIT 1;

  -- Check if caller email matches a pending or rejected doctor application (non-sensitive status only)
  SELECT da.status INTO v_app_status
  FROM public.doctor_applications AS da
  WHERE pg_catalog.lower(da.applicant_email) = pg_catalog.lower(v_profile.email)
  ORDER BY da.created_at DESC
  LIMIT 1;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_profile.id,
    'role', v_profile.role,
    'email', v_profile.email,
    'full_name', v_profile.full_name,
    'phone', v_profile.phone,
    'is_active', v_profile.is_active,
    'email_verified', (v_email_confirmed_at IS NOT NULL),
    'email_verified_at', v_email_confirmed_at,
    'patient_id', v_pat.id,
    'patient_code', v_pat.patient_code,
    'patient_is_active', v_pat.is_active,
    'doctor_id', v_doc.id,
    'doctor_status', v_doc.status,
    'doctor_accepts_bookings', v_doc.accepts_bookings,
    'doctor_application_status', v_app_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_account_context() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_account_context() TO authenticated;
