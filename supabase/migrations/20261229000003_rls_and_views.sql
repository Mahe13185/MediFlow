-- MediFlow Phase 3 — Migration 000003
-- Hardened private authorization helpers, auth signup trigger, column-level UPDATE protection,
-- default-deny RLS policies on every public table, and safe read views.
-- Note: public_doctors_view intentionally HIDES license_number until hospital confirms disclosure policy.

-- 1. Hardened private authorization helpers (ADR-09: SET search_path = '')
CREATE OR REPLACE FUNCTION private.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.role
  FROM public.profiles AS p
  WHERE p.id = auth.uid()
    AND p.is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(private.current_user_role() = 'admin', false);
$$;

CREATE OR REPLACE FUNCTION private.is_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(private.current_user_role() IN ('admin', 'receptionist'), false);
$$;

CREATE OR REPLACE FUNCTION private.current_doctor_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT d.id
  FROM public.doctors AS d
  JOIN public.profiles AS p ON p.id = d.profile_id
  WHERE p.id = auth.uid()
    AND p.is_active = true
    AND p.role = 'doctor'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.can_access_patient(
  p_patient_id uuid,
  p_required_scope text DEFAULT 'view'
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.patient_account_access AS paa
    JOIN public.profiles AS pr ON pr.id = paa.profile_id
    WHERE paa.profile_id = auth.uid()
      AND pr.is_active = true
      AND paa.patient_id = p_patient_id
      AND paa.status = 'active'
      -- Automatic revocation guard for legally applicable adulthood transition hook
      AND (
        paa.authorization_type <> 'guardian_minor'
        OR paa.adulthood_transition_date IS NULL
        OR paa.adulthood_transition_date > (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::date
      )
      AND (
        (p_required_scope = 'view' AND (paa.can_view_records OR paa.can_book OR paa.can_manage_documents))
        OR (p_required_scope = 'book' AND paa.can_book)
        OR (p_required_scope = 'records' AND paa.can_view_records)
        OR (p_required_scope = 'documents' AND paa.can_manage_documents)
      )
  );
$$;

-- Doctor historical medical-record access respects hospital_settings.doctor_post_consult_access_days.
-- Fail-safe: when NULL (hospital has not set duration yet), access covers active care only.
CREATE OR REPLACE FUNCTION private.doctor_has_patient_record_access(p_patient_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.appointments AS a
    CROSS JOIN public.hospital_settings AS hs
    WHERE a.doctor_id = private.current_doctor_id()
      AND a.patient_id = p_patient_id
      AND hs.id = 1
      AND (
        a.status IN ('confirmed', 'checked_in', 'in_consultation')
        OR (
          a.status = 'completed'
          AND hs.doctor_post_consult_access_days IS NOT NULL
          AND a.slot_end >= pg_catalog.now() - pg_catalog.make_interval(days => hs.doctor_post_consult_access_days)
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION private.write_audit_log(
  p_actor_id uuid,
  p_actor_role text,
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_patient_id uuid,
  p_summary text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.audit_logs (
    actor_id,
    actor_role,
    action,
    entity_type,
    entity_id,
    patient_id,
    summary,
    metadata
  )
  VALUES (
    p_actor_id,
    p_actor_role,
    p_action,
    p_entity_type,
    p_entity_id,
    p_patient_id,
    p_summary,
    COALESCE(p_metadata, '{}'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION private.current_user_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_staff() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.current_doctor_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.can_access_patient(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.doctor_has_patient_record_access(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.write_audit_log(uuid, text, text, text, uuid, uuid, text, jsonb)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION private.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_staff() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_doctor_id() TO authenticated;
GRANT EXECUTE ON FUNCTION private.can_access_patient(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.doctor_has_patient_record_access(uuid) TO authenticated;

-- 2. Auth signup trigger: ALWAYS forces role = 'patient', ignoring raw_user_meta_data (ADR-07)
CREATE OR REPLACE FUNCTION private.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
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
    COALESCE(NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'full_name'), ''), 'New User'),
    NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'phone'), ''),
    true,
    NEW.email_confirmed_at
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.handle_new_auth_user() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION private.handle_new_auth_user();

-- Keep profiles.email_verified_at & email mirrored strictly from auth.users
CREATE OR REPLACE FUNCTION private.sync_auth_user_updates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (OLD.email IS DISTINCT FROM NEW.email)
     OR (OLD.email_confirmed_at IS DISTINCT FROM NEW.email_confirmed_at) THEN
    UPDATE public.profiles
    SET
      email = pg_catalog.lower(COALESCE(NEW.email, email)),
      email_verified_at = NEW.email_confirmed_at
    WHERE id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.sync_auth_user_updates() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_on_auth_user_updated
  AFTER UPDATE OF email, email_confirmed_at ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION private.sync_auth_user_updates();

-- 3. Column-level protection triggers (defense-in-depth alongside column GRANTs — ADR-07)
CREATE OR REPLACE FUNCTION private.protect_profile_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- Allow privileged DB owner / service_role migrations or Auth triggers
  IF current_setting('role', true) = 'authenticated' THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.is_active IS DISTINCT FROM OLD.is_active
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.email_verified_at IS DISTINCT FROM OLD.email_verified_at THEN
      RAISE EXCEPTION 'Protected profile columns cannot be modified directly.'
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
  IF current_setting('role', true) = 'authenticated'
     AND NOT private.is_admin() THEN
    -- Patients may independently update contact details/address only;
    -- identity fields (full_legal_name, date_of_birth, patient_code) require verification/staff.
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

CREATE OR REPLACE FUNCTION private.protect_doctor_credential_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_setting('role', true) = 'authenticated'
     AND NOT private.is_admin() THEN
    -- Doctors may update contact/bio/photo/experience/offered durations via approved paths;
    -- license_number, qualifications, and specialty require Admin approval (doctor_profile_change_requests).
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

REVOKE ALL ON FUNCTION private.protect_profile_columns() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.protect_patient_identity_columns() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.protect_doctor_credential_columns() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_protect_profile_columns
  BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.protect_profile_columns();
CREATE TRIGGER trg_protect_patient_identity_columns
  BEFORE UPDATE ON public.patients FOR EACH ROW EXECUTE FUNCTION private.protect_patient_identity_columns();
CREATE TRIGGER trg_protect_doctor_credential_columns
  BEFORE UPDATE ON public.doctors FOR EACH ROW EXECUTE FUNCTION private.protect_doctor_credential_columns();

-- 4. Revoke broad privileges by default & apply least-privilege column GRANTs
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.hospital_settings TO authenticated;
GRANT UPDATE ON public.hospital_settings TO authenticated; -- RLS limits to admin

GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (full_name, phone) ON public.profiles TO authenticated;

GRANT SELECT ON public.patients TO authenticated;
GRANT UPDATE (
  mobile_number,
  gender,
  blood_group,
  address_line1,
  address_line2,
  city,
  state,
  postal_code,
  emergency_contact_name,
  emergency_contact_phone
) ON public.patients TO authenticated;

GRANT SELECT ON public.patient_account_access TO authenticated;
GRANT SELECT ON public.departments TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.departments TO authenticated; -- RLS limits writes to admin

GRANT SELECT ON public.doctor_applications TO authenticated;
GRANT SELECT ON public.doctors TO authenticated;
GRANT UPDATE (bio, profile_photo_path, experience_years, offered_durations_minutes, buffer_minutes)
  ON public.doctors TO authenticated;

GRANT SELECT, INSERT ON public.doctor_profile_change_requests TO authenticated;
GRANT SELECT ON public.doctor_schedules TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.doctor_unavailability TO authenticated; -- RLS limits writes
GRANT SELECT ON public.appointments TO authenticated;
GRANT SELECT ON public.appointment_events TO authenticated;
GRANT SELECT ON public.resolution_tasks TO authenticated;
GRANT SELECT ON public.documents TO authenticated;
GRANT SELECT ON public.notifications TO authenticated; -- RLS limits to admin
GRANT SELECT ON public.audit_logs TO authenticated; -- RLS limits to admin

-- Explicit defense-in-depth revokes on append-only ledgers
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.audit_logs FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.appointment_events FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.appointments FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.notifications FROM anon, authenticated;

-- 5. Enable & FORCE Row Level Security on every public table
ALTER TABLE public.hospital_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hospital_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients FORCE ROW LEVEL SECURITY;
ALTER TABLE public.patient_account_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_account_access FORCE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments FORCE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_applications FORCE ROW LEVEL SECURITY;
ALTER TABLE public.doctors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctors FORCE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_profile_change_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_profile_change_requests FORCE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_schedules FORCE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_unavailability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_unavailability FORCE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments FORCE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.resolution_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resolution_tasks FORCE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents FORCE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications FORCE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;

-- 6. RLS Policies (default-deny where omitted)

-- hospital_settings
CREATE POLICY hospital_settings_read_auth ON public.hospital_settings
  FOR SELECT TO authenticated USING (private.current_user_role() IS NOT NULL);
CREATE POLICY hospital_settings_update_admin ON public.hospital_settings
  FOR UPDATE TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());

-- profiles
CREATE POLICY profiles_select_policy ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR private.is_staff());
CREATE POLICY profiles_update_self ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid() AND is_active = true)
  WITH CHECK (id = auth.uid());

-- patients
CREATE POLICY patients_select_policy ON public.patients
  FOR SELECT TO authenticated
  USING (
    private.is_staff()
    OR private.can_access_patient(id, 'view')
    OR private.doctor_has_patient_record_access(id)
  );
CREATE POLICY patients_update_policy ON public.patients
  FOR UPDATE TO authenticated
  USING (private.is_admin() OR private.can_access_patient(id, 'view'))
  WITH CHECK (private.is_admin() OR private.can_access_patient(id, 'view'));

-- patient_account_access
CREATE POLICY paa_select_policy ON public.patient_account_access
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR private.is_staff());

-- departments
CREATE POLICY departments_select_auth ON public.departments
  FOR SELECT TO authenticated USING (is_active = true OR private.is_admin());
CREATE POLICY departments_write_admin ON public.departments
  FOR ALL TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());

-- doctor_applications (Admin only; public submits via Edge Function)
CREATE POLICY doctor_applications_admin_select ON public.doctor_applications
  FOR SELECT TO authenticated USING (private.is_admin());

-- doctors (anon uses public_doctors_view ONLY)
CREATE POLICY doctors_select_policy ON public.doctors
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR private.is_staff() OR status = 'active');
CREATE POLICY doctors_update_policy ON public.doctors
  FOR UPDATE TO authenticated
  USING (profile_id = auth.uid() OR private.is_admin())
  WITH CHECK (profile_id = auth.uid() OR private.is_admin());

-- doctor_profile_change_requests
CREATE POLICY dpcr_select_policy ON public.doctor_profile_change_requests
  FOR SELECT TO authenticated
  USING (doctor_id = private.current_doctor_id() OR private.is_admin());
CREATE POLICY dpcr_insert_doctor ON public.doctor_profile_change_requests
  FOR INSERT TO authenticated
  WITH CHECK (doctor_id = private.current_doctor_id() AND requested_by = auth.uid() AND status = 'pending');

-- doctor_schedules (writes go through update_doctor_schedule() RPC — C-05)
CREATE POLICY doctor_schedules_select_policy ON public.doctor_schedules
  FOR SELECT TO authenticated
  USING (doctor_id = private.current_doctor_id() OR private.is_staff() OR is_active = true);

-- doctor_unavailability
CREATE POLICY doctor_unavailability_select_policy ON public.doctor_unavailability
  FOR SELECT TO authenticated
  USING (private.current_user_role() IS NOT NULL);
CREATE POLICY doctor_unavailability_insert_policy ON public.doctor_unavailability
  FOR INSERT TO authenticated
  WITH CHECK (
    (private.is_admin())
    OR (doctor_id = private.current_doctor_id() AND type <> 'holiday' AND created_by = auth.uid())
  );

-- appointments (writes go exclusively through hardened RPCs)
CREATE POLICY appointments_select_policy ON public.appointments
  FOR SELECT TO authenticated
  USING (
    private.is_staff()
    OR doctor_id = private.current_doctor_id()
    OR private.can_access_patient(patient_id, 'view')
  );

-- appointment_events
CREATE POLICY appointment_events_select_policy ON public.appointment_events
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.appointments AS a
      WHERE a.id = appointment_events.appointment_id
        AND (
          private.is_staff()
          OR a.doctor_id = private.current_doctor_id()
          OR private.can_access_patient(a.patient_id, 'view')
        )
    )
  );

-- resolution_tasks
CREATE POLICY resolution_tasks_select_staff ON public.resolution_tasks
  FOR SELECT TO authenticated USING (private.is_staff());

-- documents (Help Desk read/download allowed per Decision 12/C-02; downloads audited via Edge Function)
CREATE POLICY documents_select_policy ON public.documents
  FOR SELECT TO authenticated
  USING (
    private.is_staff()
    OR private.can_access_patient(patient_id, 'records')
    OR private.can_access_patient(patient_id, 'documents')
    OR private.doctor_has_patient_record_access(patient_id)
  );

-- notifications (Admin only)
CREATE POLICY notifications_select_admin ON public.notifications
  FOR SELECT TO authenticated USING (private.is_admin());

-- audit_logs (Admin read-only)
CREATE POLICY audit_logs_select_admin ON public.audit_logs
  FOR SELECT TO authenticated USING (private.is_admin());

-- 7. Safe Read Views
CREATE OR REPLACE VIEW public.public_departments_view AS
  SELECT id, name, slug, description, display_order
  FROM public.departments
  WHERE is_active = true;

-- Explicitly HIDES license_number (registration number), email, phone, and deactivation metadata
CREATE OR REPLACE VIEW public.public_doctors_view AS
  SELECT
    d.id,
    d.department_id,
    p.full_name,
    d.specialty,
    d.qualifications,
    d.experience_years,
    d.bio,
    d.offered_durations_minutes,
    d.profile_photo_path
  FROM public.doctors AS d
  JOIN public.profiles AS p ON p.id = d.profile_id
  WHERE d.status = 'active'
    AND d.accepts_bookings = true
    AND p.is_active = true;

-- Staff summary view uses security_invoker = true so underlying table RLS is strictly enforced
CREATE OR REPLACE VIEW public.helpdesk_patient_summary_view
WITH (security_invoker = true) AS
  SELECT
    id,
    patient_code,
    full_legal_name,
    date_of_birth,
    email,
    mobile_number,
    is_email_notifications_enabled,
    is_active,
    created_at
  FROM public.patients;

GRANT SELECT ON public.public_departments_view TO anon, authenticated;
GRANT SELECT ON public.public_doctors_view TO anon, authenticated;
GRANT SELECT ON public.helpdesk_patient_summary_view TO authenticated;

-- 8. Private Storage Bucket Configuration (default-deny storage.objects — ADR-06)
-- Zero direct SELECT/INSERT/UPDATE/DELETE policies are added for anon or authenticated.
-- All uploads/downloads are brokered exclusively via Edge Functions issuing short-lived signed URLs.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'patient-documents',
  'patient-documents',
  false,
  10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png']::text[]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;
