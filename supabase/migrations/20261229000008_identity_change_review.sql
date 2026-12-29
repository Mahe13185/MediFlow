-- MediFlow Phase 5 Milestone 2 — Admin & Help Desk Patient Identity-Change Review
-- Adds:
--   1. Hardened current_user guard on private.protect_patient_identity_columns() and
--      private.protect_profile_columns() so direct PostgREST mutations by role 'authenticated'
--      remain strictly blocked while audited SECURITY DEFINER RPCs run as table owner.
--   2. public.list_patient_identity_change_requests(p_status) — minimum-necessary staff queue RPC
--      (excludes unrelated medical records, documents, and appointments).
--   3. public.review_patient_identity_change_request(p_request_id, p_decision, p_review_notes) —
--      atomic approval/rejection RPC with deterministic lock order (patient -> request),
--      strict role + active-status checks, no self-review, no re-review, mandatory rejection comment,
--      patient_code preservation, profile full_name sync, immutable audit logs (no sensitive values
--      in metadata), and transactional outbox email notification queueing.

-- 1. Tighten column-protection triggers to inspect current_user (not only GUC 'role')
--    so direct authenticated updates stay blocked while owner-owned SECURITY DEFINER RPCs work.
CREATE OR REPLACE FUNCTION private.protect_profile_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user = 'authenticated' THEN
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

CREATE OR REPLACE FUNCTION private.protect_patient_identity_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user = 'authenticated' AND NOT private.is_admin() THEN
    IF NEW.patient_code IS DISTINCT FROM OLD.patient_code
       OR NEW.full_legal_name IS DISTINCT FROM OLD.full_legal_name
       OR NEW.date_of_birth IS DISTINCT FROM OLD.date_of_birth
       OR NEW.is_active IS DISTINCT FROM OLD.is_active
       OR NEW.deactivated_at IS DISTINCT FROM OLD.deactivated_at
       OR NEW.deactivated_by IS DISTINCT FROM OLD.deactivated_by THEN
      RAISE EXCEPTION 'Identity and status fields require hospital verification.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.protect_profile_columns() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.protect_patient_identity_columns() FROM PUBLIC, anon, authenticated;

-- 2. Staff review queue RPC (minimum-necessary fields only; Admin & Help Desk only)
CREATE OR REPLACE FUNCTION public.list_patient_identity_change_requests(
  p_status text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  patient_id uuid,
  patient_code text,
  patient_full_legal_name text,
  requested_by uuid,
  field_name text,
  current_value text,
  requested_value text,
  reason text,
  supporting_info text,
  status text,
  reviewed_by uuid,
  reviewer_name text,
  reviewed_at timestamptz,
  review_notes text,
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

  IF NOT private.is_staff() THEN
    RAISE EXCEPTION 'FORBIDDEN: Only authorized Admin or Help Desk staff can review identity change requests.'
      USING ERRCODE = '42501';
  END IF;

  IF v_status IS NOT NULL AND v_status NOT IN ('pending', 'approved', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Status filter must be pending, approved, or rejected.'
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    r.id,
    r.patient_id,
    pt.patient_code,
    pt.full_legal_name AS patient_full_legal_name,
    r.requested_by,
    r.field_name,
    r.current_value,
    r.requested_value,
    r.reason,
    r.supporting_info,
    r.status,
    r.reviewed_by,
    rev.full_name AS reviewer_name,
    r.reviewed_at,
    r.review_notes,
    r.created_at,
    r.updated_at
  FROM public.patient_identity_change_requests AS r
  JOIN public.patients AS pt ON pt.id = r.patient_id
  LEFT JOIN public.profiles AS rev ON rev.id = r.reviewed_by
  WHERE (v_status IS NULL OR r.status = v_status)
  ORDER BY
    CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END,
    r.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.list_patient_identity_change_requests(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_patient_identity_change_requests(text) TO authenticated;

-- 3. Atomic approval/rejection RPC (Admin & Help Desk only; no self-review; no re-review)
CREATE OR REPLACE FUNCTION public.review_patient_identity_change_request(
  p_request_id uuid,
  p_decision text,
  p_review_notes text DEFAULT NULL
)
RETURNS public.patient_identity_change_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reviewer public.profiles%ROWTYPE;
  v_decision text := pg_catalog.btrim(COALESCE(p_decision, ''));
  v_notes text := NULLIF(pg_catalog.btrim(p_review_notes), '');
  v_target_patient_id uuid;
  v_patient public.patients%ROWTYPE;
  v_req public.patient_identity_change_requests%ROWTYPE;
  v_new_dob date;
  v_field_label text;
  v_audit_action text;
  v_template_key text;
  v_explanation text;
  v_self_profile_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_reviewer FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR NOT v_reviewer.is_active THEN
    RAISE EXCEPTION 'ACCOUNT_DEACTIVATED: Reviewer account is inactive.' USING ERRCODE = '42501';
  END IF;

  IF v_reviewer.role NOT IN ('admin', 'receptionist') THEN
    RAISE EXCEPTION 'FORBIDDEN: Only authorized Admin or Help Desk staff can review identity change requests.'
      USING ERRCODE = '42501';
  END IF;

  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Request ID is required.' USING ERRCODE = '22023';
  END IF;

  IF v_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Decision must be approved or rejected.' USING ERRCODE = '22023';
  END IF;

  IF v_decision = 'rejected' THEN
    IF v_notes IS NULL OR pg_catalog.length(v_notes) < 5 THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: Rejection requires a meaningful comment (at least 5 characters).'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  IF v_notes IS NOT NULL AND pg_catalog.length(v_notes) > 1000 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Review comment must be 1000 characters or fewer.'
      USING ERRCODE = '22023';
  END IF;

  -- Locate parent patient_id first so locks always follow deterministic order: patient -> request
  SELECT r.patient_id INTO v_target_patient_id
  FROM public.patient_identity_change_requests AS r
  WHERE r.id = p_request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Identity change request not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_patient
  FROM public.patients AS pt
  WHERE pt.id = v_target_patient_id
  FOR UPDATE;

  SELECT * INTO v_req
  FROM public.patient_identity_change_requests AS r
  WHERE r.id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Identity change request not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'ALREADY_REVIEWED: This request has already been reviewed.'
      USING ERRCODE = '22023';
  END IF;

  IF v_req.requested_by = v_uid THEN
    RAISE EXCEPTION 'FORBIDDEN: Reviewers cannot approve or reject their own identity change request.'
      USING ERRCODE = '42501';
  END IF;

  v_field_label := CASE
    WHEN v_req.field_name = 'full_legal_name' THEN 'full legal name'
    ELSE 'date of birth'
  END;

  IF v_decision = 'approved' THEN
    IF v_req.field_name = 'full_legal_name' THEN
      IF pg_catalog.length(pg_catalog.btrim(v_req.requested_value)) < 2
         OR pg_catalog.length(pg_catalog.btrim(v_req.requested_value)) > 150 THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Requested full legal name is invalid.'
          USING ERRCODE = '22023';
      END IF;

      UPDATE public.patients
      SET full_legal_name = pg_catalog.btrim(v_req.requested_value)
      WHERE id = v_patient.id;

      -- Keep self profile display name aligned with verified legal name
      SELECT paa.profile_id INTO v_self_profile_id
      FROM public.patient_account_access AS paa
      WHERE paa.patient_id = v_patient.id
        AND paa.relationship = 'self'
        AND paa.authorization_type = 'self'
        AND paa.status = 'active'
      LIMIT 1;

      IF v_self_profile_id IS NOT NULL THEN
        UPDATE public.profiles
        SET full_name = pg_catalog.btrim(v_req.requested_value)
        WHERE id = v_self_profile_id;
      END IF;
    ELSIF v_req.field_name = 'date_of_birth' THEN
      IF v_req.requested_value !~ '^\d{4}-\d{2}-\d{2}$' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Requested date of birth format is invalid.'
          USING ERRCODE = '22023';
      END IF;
      BEGIN
        v_new_dob := v_req.requested_value::date;
      EXCEPTION WHEN others THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Requested date of birth is not a valid calendar date.'
          USING ERRCODE = '22023';
      END;
      IF v_new_dob > CURRENT_DATE THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Requested date of birth cannot be in the future.'
          USING ERRCODE = '22023';
      END IF;

      UPDATE public.patients
      SET date_of_birth = v_new_dob
      WHERE id = v_patient.id;
    ELSE
      RAISE EXCEPTION 'VALIDATION_ERROR: Unsupported identity field.' USING ERRCODE = '22023';
    END IF;

    v_audit_action := 'patient.identity_change_approved';
    v_template_key := 'identity_change_approved';
    v_explanation := 'Your request to update your ' || v_field_label || ' has been approved by authorized hospital staff.';
  ELSE
    v_audit_action := 'patient.identity_change_rejected';
    v_template_key := 'identity_change_rejected';
    v_explanation := 'Your request to update your ' || v_field_label || ' was not approved. Your existing verified record remains unchanged.';
  END IF;

  UPDATE public.patient_identity_change_requests
  SET
    status = v_decision,
    reviewed_by = v_uid,
    reviewed_at = pg_catalog.now(),
    review_notes = v_notes
  WHERE id = v_req.id
  RETURNING * INTO v_req;

  -- Append-only audit log WITHOUT sensitive identity values in metadata
  PERFORM private.write_audit_log(
    v_uid,
    v_reviewer.role,
    v_audit_action,
    'patient_identity_change_request',
    v_req.id,
    v_patient.id,
    CASE
      WHEN v_decision = 'approved' THEN 'Approved identity change request for ' || v_req.field_name || ' (' || v_patient.patient_code || ')'
      ELSE 'Rejected identity change request for ' || v_req.field_name || ' (' || v_patient.patient_code || ')'
    END,
    pg_catalog.jsonb_build_object(
      'request_id', v_req.id,
      'field_name', v_req.field_name,
      'decision', v_decision
    )
  );

  -- Queue transactional email via existing notifications outbox (when patient has email)
  -- Email delivery failures happen asynchronously in worker and never reverse this transaction.
  IF v_patient.email IS NOT NULL THEN
    INSERT INTO public.notifications (
      idempotency_key,
      channel,
      template_key,
      recipient_email,
      recipient_profile_id,
      patient_id,
      payload,
      scheduled_for
    )
    VALUES (
      'identity_change:' || v_req.id::text || ':' || v_decision,
      'email',
      v_template_key,
      pg_catalog.lower(v_patient.email),
      v_req.requested_by,
      v_patient.id,
      pg_catalog.jsonb_build_object(
        'request_id', v_req.id,
        'patient_code', v_patient.patient_code,
        'field_name', v_req.field_name,
        'decision', v_decision,
        'explanation', v_explanation,
        'review_notes', CASE WHEN v_decision = 'rejected' THEN v_notes ELSE NULL END,
        'contact_instructions', 'If you have questions or did not submit this request, please contact the hospital Help Desk.'
      ),
      pg_catalog.now()
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  RETURN v_req;
END;
$$;

REVOKE ALL ON FUNCTION public.review_patient_identity_change_request(uuid, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_patient_identity_change_request(uuid, text, text)
  TO authenticated;
