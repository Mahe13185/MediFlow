-- MediFlow Phase 11 — Secure Document Management
-- Forward-only migration: never modifies 000001–000016.
-- Reuses existing public.documents table and private 'patient-documents' Storage bucket
-- (storage.objects remains strictly default-deny — zero direct browser read/write policies).
--
-- Security notes:
--   - All SECURITY DEFINER RPCs enforce SET search_path = '' and explicit schema qualification.
--   - Storage paths are ALWAYS generated server-side; client paths are never accepted.
--   - Signed URLs are NEVER stored or logged in PostgreSQL or audit_logs.
--   - Doctor historical access strictly enforces hospital_settings.doctor_post_consult_access_days
--     (denied when NULL/unset).
--   - Admin oversight exposes metadata only; medical document download is denied to Admin by default.
--   - Help Desk access follows C-02 / Decision 12 (audited actor/patient/document/action/timestamp;
--     mandatory access-reason prompt remains deferred).

-- =============================================================================
-- 1. Extend existing public.documents with scoped idempotency & rejection metadata
-- =============================================================================
ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS rejection_reason text;

CREATE UNIQUE INDEX IF NOT EXISTS documents_uploader_idempotency_uidx
  ON public.documents (uploaded_by, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- =============================================================================
-- 2. Patient RPCs (self-scoped, soft-hide never deletes underlying file)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.list_my_documents()
RETURNS TABLE (
  id uuid,
  patient_id uuid,
  appointment_id uuid,
  appointment_code text,
  title text,
  category text,
  document_source text,
  original_filename text,
  mime_type text,
  file_size_bytes bigint,
  uploaded_by_role text,
  upload_status text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_pat_id uuid := private.get_my_self_patient_id();
BEGIN
  IF v_uid IS NULL OR v_pat_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: Authenticated active patient required.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    d.id,
    d.patient_id,
    d.appointment_id,
    a.appointment_code,
    d.title,
    d.category,
    d.document_source,
    d.original_filename,
    d.mime_type,
    d.file_size_bytes,
    d.uploaded_by_role,
    d.upload_status,
    d.created_at
  FROM public.documents AS d
  LEFT JOIN public.appointments AS a ON a.id = d.appointment_id
  WHERE d.patient_id = v_pat_id
    AND d.upload_status = 'verified'
    AND d.removed_at IS NULL
  ORDER BY d.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.list_my_documents() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_my_documents() TO authenticated;

CREATE OR REPLACE FUNCTION public.hide_my_document(p_document_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_doc public.documents%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_doc
  FROM public.documents
  WHERE id = p_document_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Document not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT COALESCE(private.can_access_patient(v_doc.patient_id, 'documents'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN: You may only hide your own documents.' USING ERRCODE = '42501';
  END IF;

  IF v_doc.removed_at IS NOT NULL THEN
    RETURN pg_catalog.jsonb_build_object('id', v_doc.id, 'hidden', true, 'already_hidden', true);
  END IF;

  UPDATE public.documents
  SET removed_at = pg_catalog.now(),
      removed_by = v_uid
  WHERE id = v_doc.id;

  PERFORM private.write_audit_log(
    v_uid,
    'patient',
    'document.hidden_by_patient',
    'document',
    v_doc.id,
    v_doc.patient_id,
    'Patient hid document from visible list (underlying file preserved).',
    pg_catalog.jsonb_build_object('document_id', v_doc.id, 'category', v_doc.category)
  );

  RETURN pg_catalog.jsonb_build_object('id', v_doc.id, 'hidden', true, 'already_hidden', false);
END;
$$;

REVOKE ALL ON FUNCTION public.hide_my_document(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hide_my_document(uuid) TO authenticated;

-- =============================================================================
-- 3. Doctor RPCs (strictly scoped by private.doctor_has_patient_record_access)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.list_doctor_accessible_patients()
RETURNS TABLE (
  patient_id uuid,
  patient_code text,
  full_legal_name text,
  latest_appointment_id uuid,
  latest_appointment_code text,
  latest_appointment_status text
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
  IF v_uid IS NULL OR v_role IS DISTINCT FROM 'doctor' OR v_doc_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: Active doctor account required.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT DISTINCT ON (p.id)
    p.id AS patient_id,
    p.patient_code,
    p.full_legal_name,
    a.id AS latest_appointment_id,
    a.appointment_code AS latest_appointment_code,
    a.status AS latest_appointment_status
  FROM public.appointments AS a
  JOIN public.patients AS p ON p.id = a.patient_id
  WHERE a.doctor_id = v_doc_id
    AND COALESCE(private.doctor_has_patient_record_access(p.id), false)
  ORDER BY p.id, a.slot_start DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.list_doctor_accessible_patients() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_doctor_accessible_patients() TO authenticated;

CREATE OR REPLACE FUNCTION public.list_doctor_documents(p_patient_id uuid DEFAULT NULL)
RETURNS TABLE (
  id uuid,
  patient_id uuid,
  patient_code text,
  patient_name text,
  appointment_id uuid,
  appointment_code text,
  title text,
  category text,
  document_source text,
  original_filename text,
  mime_type text,
  file_size_bytes bigint,
  uploaded_by_role text,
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
  IF v_uid IS NULL OR v_role IS DISTINCT FROM 'doctor' OR v_doc_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: Active doctor account required.' USING ERRCODE = '42501';
  END IF;

  IF p_patient_id IS NOT NULL AND NOT COALESCE(private.doctor_has_patient_record_access(p_patient_id), false) THEN
    RAISE EXCEPTION 'FORBIDDEN: No active authorized care relationship or post-consultation window for this patient.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    d.id,
    d.patient_id,
    p.patient_code,
    p.full_legal_name AS patient_name,
    d.appointment_id,
    a.appointment_code,
    d.title,
    d.category,
    d.document_source,
    d.original_filename,
    d.mime_type,
    d.file_size_bytes,
    d.uploaded_by_role,
    d.created_at
  FROM public.documents AS d
  JOIN public.patients AS p ON p.id = d.patient_id
  LEFT JOIN public.appointments AS a ON a.id = d.appointment_id
  WHERE d.upload_status = 'verified'
    AND d.removed_at IS NULL
    AND (p_patient_id IS NULL OR d.patient_id = p_patient_id)
    AND COALESCE(private.doctor_has_patient_record_access(d.patient_id), false)
  ORDER BY d.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.list_doctor_documents(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_doctor_documents(uuid) TO authenticated;

-- =============================================================================
-- 4. Staff Metadata Listing (Help Desk: minimum-necessary + downloadable; Admin: metadata oversight)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.list_documents_for_staff(
  p_patient_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 50
)
RETURNS TABLE (
  id uuid,
  patient_id uuid,
  patient_code text,
  appointment_id uuid,
  appointment_code text,
  title text,
  category text,
  document_source text,
  original_filename text,
  mime_type text,
  file_size_bytes bigint,
  uploaded_by_role text,
  upload_status text,
  removed_at timestamptz,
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
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
BEGIN
  IF v_uid IS NULL OR NOT COALESCE(private.is_staff(), false) THEN
    RAISE EXCEPTION 'FORBIDDEN: Active Help Desk or Admin staff required.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    d.id,
    d.patient_id,
    p.patient_code,
    d.appointment_id,
    a.appointment_code,
    d.title,
    d.category,
    d.document_source,
    d.original_filename,
    d.mime_type,
    d.file_size_bytes,
    d.uploaded_by_role,
    d.upload_status,
    d.removed_at,
    d.created_at
  FROM public.documents AS d
  JOIN public.patients AS p ON p.id = d.patient_id
  LEFT JOIN public.appointments AS a ON a.id = d.appointment_id
  WHERE (p_patient_id IS NULL OR d.patient_id = p_patient_id)
    AND (
      v_role = 'admin'
      OR (d.upload_status = 'verified' AND d.removed_at IS NULL AND d.document_source = 'patient_history')
    )
  ORDER BY d.created_at DESC
  LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.list_documents_for_staff(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_documents_for_staff(uuid, integer) TO authenticated;

-- =============================================================================
-- 5. service_role-only Edge Function RPCs (Upload Authorization, Finalization, Download Authorization)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.authorize_document_upload(
  p_actor_id uuid,
  p_actor_role text,
  p_patient_id uuid,
  p_appointment_id uuid,
  p_category text,
  p_title text,
  p_original_filename text,
  p_mime_type text,
  p_file_size_bytes bigint,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_hs public.hospital_settings%ROWTYPE;
  v_prof public.profiles%ROWTYPE;
  v_doc_source text;
  v_appt public.appointments%ROWTYPE;
  v_existing public.documents%ROWTYPE;
  v_doc_id uuid := pg_catalog.gen_random_uuid();
  v_ext text;
  v_safe_path text;
  v_title text := pg_catalog.btrim(COALESCE(p_title, ''));
  v_filename text := pg_catalog.left(pg_catalog.regexp_replace(COALESCE(p_original_filename, 'document'), '[^A-Za-z0-9._-]', '_', 'g'), 140);
  v_idem text := NULLIF(pg_catalog.btrim(COALESCE(p_idempotency_key, '')), '');
  v_actor_doc_id uuid;
  v_has_pat_access boolean := false;
BEGIN
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Missing uploader identity.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id = p_actor_id AND is_active = true;
  IF NOT FOUND OR v_prof.role IS DISTINCT FROM p_actor_role THEN
    RAISE EXCEPTION 'FORBIDDEN: Uploader account is inactive or role mismatch.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_hs FROM public.hospital_settings WHERE id = 1;

  IF p_file_size_bytes IS NULL OR p_file_size_bytes <= 0 OR p_file_size_bytes > v_hs.max_document_size_bytes THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: File size must be between 1 byte and % bytes.', v_hs.max_document_size_bytes
      USING ERRCODE = '22023';
  END IF;

  IF p_mime_type IS NULL OR NOT (p_mime_type = ANY(v_hs.allowed_document_mime_types)) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Unsupported file type. Allowed: PDF, JPG, JPEG, PNG.'
      USING ERRCODE = '22023';
  END IF;

  IF p_category NOT IN ('prescription', 'lab_report', 'imaging', 'referral', 'other') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Invalid document category.' USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.length(v_title) < 2 OR pg_catalog.length(v_title) > 120 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Document title must be 2–120 characters.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.patients WHERE id = p_patient_id AND is_active = true) THEN
    RAISE EXCEPTION 'NOT_FOUND: Active patient record not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Scoped idempotency replay check
  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.documents
    WHERE uploaded_by = p_actor_id
      AND idempotency_key = v_idem;
    IF FOUND THEN
      RETURN pg_catalog.jsonb_build_object(
        'idempotent_replay', true,
        'document_id', v_existing.id,
        'upload_status', v_existing.upload_status,
        'storage_path', v_existing.storage_path
      );
    END IF;
  END IF;

  -- Role-specific authorization (never trust browser role or path)
  IF p_actor_role = 'patient' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.patient_account_access AS paa
      WHERE paa.profile_id = p_actor_id
        AND paa.patient_id = p_patient_id
        AND paa.status = 'active'
        AND (paa.adulthood_transition_date IS NULL OR paa.adulthood_transition_date > CURRENT_DATE)
        AND paa.can_manage_documents = true
    ) INTO v_has_pat_access;

    IF NOT COALESCE(v_has_pat_access, false) THEN
      RAISE EXCEPTION 'FORBIDDEN: Patients may only upload documents for their own authorized record.'
        USING ERRCODE = '42501';
    END IF;
    v_doc_source := 'patient_history';
  ELSIF p_actor_role = 'doctor' THEN
    SELECT d.id INTO v_actor_doc_id
    FROM public.doctors AS d
    WHERE d.profile_id = p_actor_id AND d.status = 'active';

    IF v_actor_doc_id IS NULL THEN
      RAISE EXCEPTION 'FORBIDDEN: Active doctor profile required.' USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.appointments AS a
      WHERE a.doctor_id = v_actor_doc_id
        AND a.patient_id = p_patient_id
        AND (
          a.status IN ('confirmed', 'checked_in', 'in_consultation')
          OR (
            a.status = 'completed'
            AND v_hs.doctor_post_consult_access_days IS NOT NULL
            AND a.slot_end >= pg_catalog.now() - pg_catalog.make_interval(days => v_hs.doctor_post_consult_access_days)
          )
        )
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: Doctor does not have an active care relationship or valid post-consultation window for this patient.'
        USING ERRCODE = '42501';
    END IF;
    v_doc_source := 'consultation';
  ELSE
    RAISE EXCEPTION 'FORBIDDEN: Only patients or authorized doctors may upload medical documents.'
      USING ERRCODE = '42501';
  END IF;

  IF p_appointment_id IS NOT NULL THEN
    SELECT * INTO v_appt FROM public.appointments WHERE id = p_appointment_id;
    IF NOT FOUND OR v_appt.patient_id IS DISTINCT FROM p_patient_id THEN
      RAISE EXCEPTION 'FORBIDDEN: Appointment does not belong to the specified patient.'
        USING ERRCODE = '42501';
    END IF;
    IF p_actor_role = 'doctor' AND v_appt.doctor_id IS DISTINCT FROM v_actor_doc_id THEN
      RAISE EXCEPTION 'FORBIDDEN: Appointment is not assigned to this doctor.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  v_ext := CASE p_mime_type
    WHEN 'application/pdf' THEN 'pdf'
    WHEN 'image/jpeg' THEN 'jpg'
    WHEN 'image/png' THEN 'png'
    ELSE 'bin'
  END;

  -- Strictly server-generated opaque object path (prevents path traversal / substitution)
  v_safe_path := 'patients/' || p_patient_id::text || '/' || v_doc_id::text || '/' || pg_catalog.gen_random_uuid()::text || '.' || v_ext;

  INSERT INTO public.documents (
    id, patient_id, appointment_id, uploaded_by, uploaded_by_role,
    document_source, category, title, original_filename,
    storage_bucket, storage_path, mime_type, file_size_bytes,
    upload_status, idempotency_key
  )
  VALUES (
    v_doc_id, p_patient_id, p_appointment_id, p_actor_id, p_actor_role,
    v_doc_source, p_category, v_title, v_filename,
    'patient-documents', v_safe_path, p_mime_type, p_file_size_bytes,
    'pending', v_idem
  );

  PERFORM private.write_audit_log(
    p_actor_id, p_actor_role, 'document.upload_requested', 'document', v_doc_id, p_patient_id,
    'Authorized document upload request.',
    pg_catalog.jsonb_build_object('category', p_category, 'mime_type', p_mime_type, 'size_bytes', p_file_size_bytes, 'source', v_doc_source)
  );

  RETURN pg_catalog.jsonb_build_object(
    'idempotent_replay', false,
    'document_id', v_doc_id,
    'storage_path', v_safe_path,
    'upload_status', 'pending'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.authorize_document_upload(uuid, text, uuid, uuid, text, text, text, text, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.authorize_document_upload(uuid, text, uuid, uuid, text, text, text, text, bigint, text) TO service_role;

CREATE OR REPLACE FUNCTION public.finalize_document_upload(
  p_document_id uuid,
  p_actor_id uuid,
  p_verified boolean,
  p_actual_size_bytes bigint,
  p_sha256_checksum text DEFAULT NULL,
  p_rejection_reason text DEFAULT NULL
)
RETURNS public.documents
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_doc public.documents%ROWTYPE;
  v_new_status text := CASE WHEN COALESCE(p_verified, false) THEN 'verified' ELSE 'rejected' END;
  v_reason text := NULLIF(pg_catalog.left(pg_catalog.btrim(COALESCE(p_rejection_reason, '')), 300), '');
BEGIN
  SELECT * INTO v_doc FROM public.documents WHERE id = p_document_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Document record not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_doc.uploaded_by IS DISTINCT FROM p_actor_id THEN
    RAISE EXCEPTION 'FORBIDDEN: Only uploader may finalize this document.' USING ERRCODE = '42501';
  END IF;

  IF v_doc.upload_status <> 'pending' THEN
    RETURN v_doc;
  END IF;

  UPDATE public.documents
  SET
    upload_status = v_new_status,
    file_size_bytes = CASE WHEN p_actual_size_bytes > 0 THEN p_actual_size_bytes ELSE file_size_bytes END,
    sha256_checksum = CASE WHEN v_new_status = 'verified' THEN p_sha256_checksum ELSE NULL END,
    rejection_reason = CASE WHEN v_new_status = 'rejected' THEN v_reason ELSE NULL END
  WHERE id = v_doc.id
  RETURNING * INTO v_doc;

  PERFORM private.write_audit_log(
    p_actor_id,
    v_doc.uploaded_by_role,
    CASE WHEN v_new_status = 'verified' THEN 'document.verified' ELSE 'document.rejected' END,
    'document',
    v_doc.id,
    v_doc.patient_id,
    CASE WHEN v_new_status = 'verified' THEN 'Document passed server validation and was stored privately.' ELSE 'Document upload rejected during validation.' END,
    pg_catalog.jsonb_build_object('status', v_new_status, 'size_bytes', v_doc.file_size_bytes)
  );

  RETURN v_doc;
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_document_upload(uuid, uuid, boolean, bigint, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_document_upload(uuid, uuid, boolean, bigint, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.authorize_document_download(
  p_document_id uuid,
  p_actor_id uuid,
  p_actor_role text,
  p_mode text DEFAULT 'download'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_prof public.profiles%ROWTYPE;
  v_doc public.documents%ROWTYPE;
  v_hs public.hospital_settings%ROWTYPE;
  v_has_pat_access boolean := false;
  v_actor_doc_id uuid;
  v_action text := CASE WHEN p_mode = 'preview' THEN 'document.preview_url_issued' ELSE 'document.signed_url_issued' END;
BEGIN
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Missing caller identity.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id = p_actor_id AND is_active = true;
  IF NOT FOUND OR v_prof.role IS DISTINCT FROM p_actor_role THEN
    RAISE EXCEPTION 'FORBIDDEN: Caller account is inactive or role mismatch.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_doc FROM public.documents WHERE id = p_document_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Document not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_doc.upload_status IS DISTINCT FROM 'verified' THEN
    RAISE EXCEPTION 'FORBIDDEN: Only verified documents may be downloaded.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_hs FROM public.hospital_settings WHERE id = 1;

  IF p_actor_role = 'patient' THEN
    IF v_doc.removed_at IS NOT NULL THEN
      RAISE EXCEPTION 'NOT_FOUND: Document is no longer visible.' USING ERRCODE = 'P0002';
    END IF;
    SELECT EXISTS (
      SELECT 1 FROM public.patient_account_access AS paa
      WHERE paa.profile_id = p_actor_id
        AND paa.patient_id = v_doc.patient_id
        AND paa.status = 'active'
        AND (paa.adulthood_transition_date IS NULL OR paa.adulthood_transition_date > CURRENT_DATE)
        AND (paa.can_view_records = true OR paa.can_manage_documents = true)
    ) INTO v_has_pat_access;
    IF NOT COALESCE(v_has_pat_access, false) THEN
      RAISE EXCEPTION 'FORBIDDEN: Not authorized to access this document.' USING ERRCODE = '42501';
    END IF;
  ELSIF p_actor_role = 'doctor' THEN
    IF v_doc.removed_at IS NOT NULL THEN
      RAISE EXCEPTION 'NOT_FOUND: Document is not available.' USING ERRCODE = 'P0002';
    END IF;
    SELECT d.id INTO v_actor_doc_id
    FROM public.doctors AS d
    WHERE d.profile_id = p_actor_id AND d.status = 'active';
    IF v_actor_doc_id IS NULL THEN
      RAISE EXCEPTION 'FORBIDDEN: Active doctor profile required.' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.appointments AS a
      WHERE a.doctor_id = v_actor_doc_id
        AND a.patient_id = v_doc.patient_id
        AND (
          a.status IN ('confirmed', 'checked_in', 'in_consultation')
          OR (
            a.status = 'completed'
            AND v_hs.doctor_post_consult_access_days IS NOT NULL
            AND a.slot_end >= pg_catalog.now() - pg_catalog.make_interval(days => v_hs.doctor_post_consult_access_days)
          )
        )
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: No active care relationship or valid post-consultation window for this patient.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF p_actor_role = 'receptionist' THEN
    -- C-02 / Decision 12: Help Desk may view/download patient-uploaded documents (audited; no reason prompt in MVP)
    IF v_doc.removed_at IS NOT NULL OR v_doc.document_source IS DISTINCT FROM 'patient_history' THEN
      RAISE EXCEPTION 'FORBIDDEN: Help Desk access is limited to visible patient-uploaded documents.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF p_actor_role = 'admin' THEN
    -- Preserve strict distinction between Admin metadata oversight and medical document contents
    RAISE EXCEPTION 'FORBIDDEN: Admin metadata oversight does not grant medical document download access.'
      USING ERRCODE = '42501';
  ELSE
    RAISE EXCEPTION 'FORBIDDEN: Role cannot download documents.' USING ERRCODE = '42501';
  END IF;

  -- Record immutable audit log (actor ID, patient ID, document ID, action, timestamp — NEVER signed URL)
  PERFORM private.write_audit_log(
    p_actor_id,
    p_actor_role,
    v_action,
    'document',
    v_doc.id,
    v_doc.patient_id,
    'Issued short-lived signed URL for private document.',
    pg_catalog.jsonb_build_object(
      'staff_id', CASE WHEN p_actor_role IN ('receptionist', 'doctor') THEN p_actor_id ELSE NULL END,
      'document_id', v_doc.id,
      'patient_id', v_doc.patient_id,
      'action', v_action
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'document_id', v_doc.id,
    'storage_bucket', v_doc.storage_bucket,
    'storage_path', v_doc.storage_path,
    'original_filename', v_doc.original_filename,
    'mime_type', v_doc.mime_type
  );
END;
$$;

REVOKE ALL ON FUNCTION public.authorize_document_download(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.authorize_document_download(uuid, uuid, text, text) TO service_role;
