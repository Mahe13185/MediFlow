-- MediFlow Phase 5 Milestone 1 — Patient Profile Management & Legal Identity Change Requests
-- Adds:
--   1. public.patient_identity_change_requests table (pending/approved/rejected) with
--      strict RLS, zero direct client writes, duplicate-pending unique partial index,
--      and self-approval prevention constraint.
--   2. private.get_my_self_patient_id() helper strictly scoped to relationship='self'
--      and authorization_type='self' so dependent records are never mixed in.
--   3. public.get_my_patient_profile(), public.update_my_patient_profile(...), and
--      public.submit_patient_identity_change_request(...) hardened RPCs.
--   4. Audit trigger private.audit_patient_contact_updates() for every permitted update.
--   5. Enhanced private.sync_auth_user_updates() to keep public.patients.email aligned
--      with auth.users.email after verified email changes and log audit events.
--   6. Defense-in-depth lock preventing patients from modifying profiles.full_name directly
--      so header identity stays aligned with verified patients.full_legal_name.
--
-- Note: Admin/Help Desk approval workflow UI is intentionally NOT included in this milestone.

-- 1. Legal identity change requests table
CREATE TABLE public.patient_identity_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  field_name text NOT NULL CHECK (field_name IN ('full_legal_name', 'date_of_birth')),
  current_value text NOT NULL CHECK (length(btrim(current_value)) > 0),
  requested_value text NOT NULL CHECK (length(btrim(requested_value)) > 0),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 5 AND 1000),
  supporting_info text NULL CHECK (supporting_info IS NULL OR length(supporting_info) <= 1000),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reviewed_at timestamptz NULL,
  review_notes text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT patient_id_change_value_diff CHECK (btrim(requested_value) <> btrim(current_value)),
  CONSTRAINT patient_id_change_review_check CHECK (
    status = 'pending' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
  ),
  CONSTRAINT patient_id_change_no_self_approval CHECK (
    reviewed_by IS NULL OR reviewed_by <> requested_by
  )
);

-- Prevent duplicate pending requests for the same patient and field
CREATE UNIQUE INDEX patient_identity_change_requests_pending_uidx
  ON public.patient_identity_change_requests (patient_id, field_name)
  WHERE status = 'pending';

CREATE INDEX patient_identity_change_requests_patient_idx
  ON public.patient_identity_change_requests (patient_id, created_at DESC);

CREATE INDEX patient_identity_change_requests_status_idx
  ON public.patient_identity_change_requests (status, created_at DESC);

CREATE TRIGGER trg_patient_identity_change_requests_updated_at
  BEFORE UPDATE ON public.patient_identity_change_requests
  FOR EACH ROW
  EXECUTE FUNCTION private.set_updated_at();

-- Strict least-privilege table grants: SELECT only (writes go through SECURITY DEFINER RPCs)
REVOKE ALL ON public.patient_identity_change_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.patient_identity_change_requests TO authenticated;

ALTER TABLE public.patient_identity_change_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_identity_change_requests FORCE ROW LEVEL SECURITY;

-- 2. Strict self-patient helper (excludes dependents to prevent accidental cross-record exposure)
CREATE OR REPLACE FUNCTION private.get_my_self_patient_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT paa.patient_id
  FROM public.patient_account_access AS paa
  JOIN public.profiles AS pr ON pr.id = paa.profile_id
  WHERE paa.profile_id = auth.uid()
    AND pr.is_active = true
    AND pr.role = 'patient'
    AND paa.relationship = 'self'
    AND paa.authorization_type = 'self'
    AND paa.status = 'active'
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION private.get_my_self_patient_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_my_self_patient_id() TO authenticated;

CREATE POLICY picr_select_policy ON public.patient_identity_change_requests
  FOR SELECT TO authenticated
  USING (
    private.is_staff()
    OR (
      requested_by = auth.uid()
      AND patient_id = private.get_my_self_patient_id()
    )
  );

-- 3. Audit trigger for permitted patient contact/profile updates (covers both RPC and direct PATCH)
CREATE OR REPLACE FUNCTION private.audit_patient_contact_updates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_changed_fields text[] := ARRAY[]::text[];
  v_actor_id uuid := auth.uid();
  v_actor_role text;
BEGIN
  IF NEW.mobile_number IS DISTINCT FROM OLD.mobile_number THEN
    v_changed_fields := array_append(v_changed_fields, 'mobile_number');
  END IF;
  IF NEW.gender IS DISTINCT FROM OLD.gender THEN
    v_changed_fields := array_append(v_changed_fields, 'gender');
  END IF;
  IF NEW.blood_group IS DISTINCT FROM OLD.blood_group THEN
    v_changed_fields := array_append(v_changed_fields, 'blood_group');
  END IF;
  IF NEW.address_line1 IS DISTINCT FROM OLD.address_line1 THEN
    v_changed_fields := array_append(v_changed_fields, 'address_line1');
  END IF;
  IF NEW.address_line2 IS DISTINCT FROM OLD.address_line2 THEN
    v_changed_fields := array_append(v_changed_fields, 'address_line2');
  END IF;
  IF NEW.city IS DISTINCT FROM OLD.city THEN
    v_changed_fields := array_append(v_changed_fields, 'city');
  END IF;
  IF NEW.state IS DISTINCT FROM OLD.state THEN
    v_changed_fields := array_append(v_changed_fields, 'state');
  END IF;
  IF NEW.postal_code IS DISTINCT FROM OLD.postal_code THEN
    v_changed_fields := array_append(v_changed_fields, 'postal_code');
  END IF;
  IF NEW.emergency_contact_name IS DISTINCT FROM OLD.emergency_contact_name THEN
    v_changed_fields := array_append(v_changed_fields, 'emergency_contact_name');
  END IF;
  IF NEW.emergency_contact_phone IS DISTINCT FROM OLD.emergency_contact_phone THEN
    v_changed_fields := array_append(v_changed_fields, 'emergency_contact_phone');
  END IF;

  IF cardinality(v_changed_fields) > 0 AND v_actor_id IS NOT NULL THEN
    SELECT p.role INTO v_actor_role FROM public.profiles AS p WHERE p.id = v_actor_id;
    PERFORM private.write_audit_log(
      v_actor_id,
      COALESCE(v_actor_role, 'unknown'),
      'patient.profile_updated',
      'patient',
      NEW.id,
      NEW.id,
      'Updated patient contact/profile details for ' || NEW.patient_code,
      pg_catalog.jsonb_build_object('changed_fields', v_changed_fields)
    );
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.audit_patient_contact_updates() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_audit_patient_contact_updates
  AFTER UPDATE ON public.patients
  FOR EACH ROW
  EXECUTE FUNCTION private.audit_patient_contact_updates();

-- 4. Lock profiles.full_name for patient accounts so it cannot diverge from verified full_legal_name
CREATE OR REPLACE FUNCTION private.protect_profile_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_setting('role', true) = 'authenticated' THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.is_active IS DISTINCT FROM OLD.is_active
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.email_verified_at IS DISTINCT FROM OLD.email_verified_at THEN
      RAISE EXCEPTION 'Protected profile columns cannot be modified directly.'
        USING ERRCODE = '42501';
    END IF;

    IF OLD.role = 'patient' AND NEW.full_name IS DISTINCT FROM OLD.full_name THEN
      RAISE EXCEPTION 'Legal name changes require hospital verification.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.protect_profile_columns() FROM PUBLIC, anon, authenticated;

-- 5. Sync verified Auth email changes to BOTH public.profiles and self public.patients row
CREATE OR REPLACE FUNCTION private.sync_auth_user_updates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_new_email text := pg_catalog.lower(COALESCE(NEW.email, OLD.email));
  v_email_changed boolean := (OLD.email IS DISTINCT FROM NEW.email);
  v_self_patient_id uuid;
  v_role text;
BEGIN
  IF v_email_changed OR (OLD.email_confirmed_at IS DISTINCT FROM NEW.email_confirmed_at) THEN
    UPDATE public.profiles
    SET
      email = v_new_email,
      email_verified_at = NEW.email_confirmed_at
    WHERE id = NEW.id
    RETURNING role INTO v_role;

    IF v_email_changed AND NEW.email IS NOT NULL THEN
      SELECT paa.patient_id
      INTO v_self_patient_id
      FROM public.patient_account_access AS paa
      WHERE paa.profile_id = NEW.id
        AND paa.relationship = 'self'
        AND paa.authorization_type = 'self'
        AND paa.status = 'active'
      LIMIT 1;

      IF v_self_patient_id IS NOT NULL THEN
        UPDATE public.patients
        SET email = v_new_email
        WHERE id = v_self_patient_id;

        PERFORM private.write_audit_log(
          NEW.id,
          COALESCE(v_role, 'patient'),
          'patient.email_changed',
          'patient',
          v_self_patient_id,
          v_self_patient_id,
          'Verified email address updated via authentication provider.',
          pg_catalog.jsonb_build_object('source', 'supabase_auth')
        );
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.sync_auth_user_updates() FROM PUBLIC, anon, authenticated;

-- 6. RPC: Fetch authenticated patient's own profile (strictly self-scoped, never dependents)
CREATE OR REPLACE FUNCTION public.get_my_patient_profile()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_patient public.patients%ROWTYPE;
  v_email_confirmed_at timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR NOT v_profile.is_active THEN
    RAISE EXCEPTION 'ACCOUNT_DEACTIVATED: Account is inactive.' USING ERRCODE = '42501';
  END IF;
  IF v_profile.role <> 'patient' THEN
    RAISE EXCEPTION 'FORBIDDEN: Only patient accounts have a self patient profile.'
      USING ERRCODE = '42501';
  END IF;

  SELECT pt.* INTO v_patient
  FROM public.patient_account_access AS paa
  JOIN public.patients AS pt ON pt.id = paa.patient_id
  WHERE paa.profile_id = v_uid
    AND paa.relationship = 'self'
    AND paa.authorization_type = 'self'
    AND paa.status = 'active'
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT u.email_confirmed_at INTO v_email_confirmed_at
  FROM auth.users AS u
  WHERE u.id = v_uid;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_patient.id,
    'patient_code', v_patient.patient_code,
    'full_legal_name', v_patient.full_legal_name,
    'date_of_birth', v_patient.date_of_birth,
    'email', v_patient.email,
    'mobile_number', v_patient.mobile_number,
    'gender', v_patient.gender,
    'blood_group', v_patient.blood_group,
    'address_line1', v_patient.address_line1,
    'address_line2', v_patient.address_line2,
    'city', v_patient.city,
    'state', v_patient.state,
    'postal_code', v_patient.postal_code,
    'emergency_contact_name', v_patient.emergency_contact_name,
    'emergency_contact_phone', v_patient.emergency_contact_phone,
    'is_email_notifications_enabled', v_patient.is_email_notifications_enabled,
    'is_active', v_patient.is_active,
    'account_is_active', v_profile.is_active,
    'email_verified', (v_email_confirmed_at IS NOT NULL),
    'email_verified_at', v_email_confirmed_at,
    'created_at', v_patient.created_at,
    'updated_at', v_patient.updated_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_patient_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_patient_profile() TO authenticated;

-- 7. RPC: Update permitted contact/address fields on authenticated patient's own profile
CREATE OR REPLACE FUNCTION public.update_my_patient_profile(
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
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_patient public.patients%ROWTYPE;
  v_mobile text := pg_catalog.btrim(COALESCE(p_mobile_number, ''));
  v_em_phone text := NULLIF(pg_catalog.btrim(p_emergency_contact_phone), '');
  v_postal text := NULLIF(pg_catalog.btrim(p_postal_code), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR NOT v_profile.is_active THEN
    RAISE EXCEPTION 'ACCOUNT_DEACTIVATED: Account is inactive.' USING ERRCODE = '42501';
  END IF;
  IF v_profile.role <> 'patient' THEN
    RAISE EXCEPTION 'FORBIDDEN: Only patient accounts may update their own profile here.'
      USING ERRCODE = '42501';
  END IF;

  SELECT pt.* INTO v_patient
  FROM public.patient_account_access AS paa
  JOIN public.patients AS pt ON pt.id = paa.patient_id
  WHERE paa.profile_id = v_uid
    AND paa.relationship = 'self'
    AND paa.authorization_type = 'self'
    AND paa.status = 'active'
  FOR UPDATE OF pt;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Patient profile was not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT v_patient.is_active THEN
    RAISE EXCEPTION 'ACCOUNT_DEACTIVATED: Patient profile is deactivated.' USING ERRCODE = '42501';
  END IF;

  IF v_mobile !~ '^[+\d][\d\s()-]{6,19}$' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Enter a valid mobile number.' USING ERRCODE = '22023';
  END IF;
  IF v_em_phone IS NOT NULL AND v_em_phone !~ '^[+\d][\d\s()-]{6,19}$' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Enter a valid emergency contact phone number.'
      USING ERRCODE = '22023';
  END IF;
  IF v_postal IS NOT NULL AND pg_catalog.length(v_postal) > 20 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Postal code must be 20 characters or fewer.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.patients
  SET
    mobile_number = v_mobile,
    gender = NULLIF(pg_catalog.btrim(p_gender), ''),
    blood_group = NULLIF(pg_catalog.btrim(p_blood_group), ''),
    address_line1 = NULLIF(pg_catalog.btrim(p_address_line1), ''),
    address_line2 = NULLIF(pg_catalog.btrim(p_address_line2), ''),
    city = NULLIF(pg_catalog.btrim(p_city), ''),
    state = NULLIF(pg_catalog.btrim(p_state), ''),
    postal_code = v_postal,
    emergency_contact_name = NULLIF(pg_catalog.btrim(p_emergency_contact_name), ''),
    emergency_contact_phone = v_em_phone
  WHERE id = v_patient.id;

  -- Keep profiles.phone synchronized with self patient mobile_number
  IF v_profile.phone IS DISTINCT FROM v_mobile THEN
    UPDATE public.profiles SET phone = v_mobile WHERE id = v_uid;
  END IF;

  RETURN public.get_my_patient_profile();
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_patient_profile(
  text, text, text, text, text, text, text, text, text, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_patient_profile(
  text, text, text, text, text, text, text, text, text, text
) TO authenticated;

-- 8. RPC: Submit legal identity change request (always status='pending'; never modifies patients)
CREATE OR REPLACE FUNCTION public.submit_patient_identity_change_request(
  p_field_name text,
  p_requested_value text,
  p_reason text,
  p_supporting_info text DEFAULT NULL
)
RETURNS public.patient_identity_change_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_patient public.patients%ROWTYPE;
  v_field text := pg_catalog.btrim(COALESCE(p_field_name, ''));
  v_requested text := pg_catalog.btrim(COALESCE(p_requested_value, ''));
  v_reason text := pg_catalog.btrim(COALESCE(p_reason, ''));
  v_support text := NULLIF(pg_catalog.btrim(p_supporting_info), '');
  v_current text;
  v_dob date;
  v_req public.patient_identity_change_requests%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR NOT v_profile.is_active THEN
    RAISE EXCEPTION 'ACCOUNT_DEACTIVATED: Account is inactive.' USING ERRCODE = '42501';
  END IF;
  IF v_profile.role <> 'patient' THEN
    RAISE EXCEPTION 'FORBIDDEN: Only patient accounts may submit self identity change requests.'
      USING ERRCODE = '42501';
  END IF;

  IF v_field NOT IN ('full_legal_name', 'date_of_birth') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Only full_legal_name or date_of_birth can be requested.'
      USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.length(v_reason) < 5 OR pg_catalog.length(v_reason) > 1000 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Reason must be between 5 and 1000 characters.'
      USING ERRCODE = '22023';
  END IF;

  IF v_support IS NOT NULL AND pg_catalog.length(v_support) > 1000 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Supporting information must be 1000 characters or fewer.'
      USING ERRCODE = '22023';
  END IF;

  -- Lock patient row to serialize concurrent submissions per patient
  SELECT pt.* INTO v_patient
  FROM public.patient_account_access AS paa
  JOIN public.patients AS pt ON pt.id = paa.patient_id
  WHERE paa.profile_id = v_uid
    AND paa.relationship = 'self'
    AND paa.authorization_type = 'self'
    AND paa.status = 'active'
  FOR UPDATE OF pt;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Patient profile was not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT v_patient.is_active THEN
    RAISE EXCEPTION 'ACCOUNT_DEACTIVATED: Patient profile is deactivated.' USING ERRCODE = '42501';
  END IF;

  IF v_field = 'full_legal_name' THEN
    IF pg_catalog.length(v_requested) < 2 OR pg_catalog.length(v_requested) > 150 THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: Requested full legal name must be 2 to 150 characters.'
        USING ERRCODE = '22023';
    END IF;
    v_current := v_patient.full_legal_name;
  ELSE
    IF v_requested !~ '^\d{4}-\d{2}-\d{2}$' THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: Requested date of birth must be in YYYY-MM-DD format.'
        USING ERRCODE = '22023';
    END IF;
    BEGIN
      v_dob := v_requested::date;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: Requested date of birth is not a valid calendar date.'
        USING ERRCODE = '22023';
    END;
    IF v_dob > CURRENT_DATE THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: Requested date of birth cannot be in the future.'
        USING ERRCODE = '22023';
    END IF;
    v_requested := pg_catalog.to_char(v_dob, 'YYYY-MM-DD');
    v_current := pg_catalog.to_char(v_patient.date_of_birth, 'YYYY-MM-DD');
  END IF;

  IF v_requested = v_current THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Requested value must differ from your current verified value.'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.patient_identity_change_requests AS r
    WHERE r.patient_id = v_patient.id
      AND r.field_name = v_field
      AND r.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'DUPLICATE_REQUEST: A pending request for this field already exists.'
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.patient_identity_change_requests (
    patient_id,
    requested_by,
    field_name,
    current_value,
    requested_value,
    reason,
    supporting_info,
    status
  )
  VALUES (
    v_patient.id,
    v_uid,
    v_field,
    v_current,
    v_requested,
    v_reason,
    v_support,
    'pending'
  )
  RETURNING * INTO v_req;

  PERFORM private.write_audit_log(
    v_uid,
    'patient',
    'patient.identity_change_requested',
    'patient_identity_change_request',
    v_req.id,
    v_patient.id,
    'Submitted legal identity change request for ' || v_field || ' (' || v_patient.patient_code || ')',
    pg_catalog.jsonb_build_object('field_name', v_field)
  );

  RETURN v_req;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_patient_identity_change_request(text, text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_patient_identity_change_request(text, text, text, text)
  TO authenticated;
