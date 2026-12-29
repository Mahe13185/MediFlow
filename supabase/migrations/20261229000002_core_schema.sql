-- MediFlow Phase 3 — Migration 000002
-- Core initial-release MVP schema (single physical hospital, no multi-tenancy).
-- Explicitly EXCLUDES deferred support_tickets/support_ticket_messages,
-- and excludes Aadhaar, PAN, and ABHA/ABDM identifiers.
-- All business defaults reflect user-preferred proposals pending hospital/client sign-off.

-- 1. hospital_settings (single-row configuration table)
CREATE TABLE public.hospital_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  hospital_name text NOT NULL DEFAULT 'MediFlow Hospital',
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  -- Mon (1) .. Sat (6) open; Sunday (0) closed
  open_days_of_week smallint[] NOT NULL DEFAULT ARRAY[1, 2, 3, 4, 5, 6]::smallint[]
    CHECK (open_days_of_week <@ ARRAY[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  operating_start_time time NOT NULL DEFAULT '09:00',
  operating_end_time time NOT NULL DEFAULT '18:00',
  min_booking_lead_minutes integer NOT NULL DEFAULT 60
    CHECK (min_booking_lead_minutes BETWEEN 0 AND 1440),
  max_booking_horizon_days integer NOT NULL DEFAULT 30
    CHECK (max_booking_horizon_days BETWEEN 1 AND 90),
  slot_grid_minutes integer NOT NULL DEFAULT 15
    CHECK (slot_grid_minutes IN (5, 10, 15, 20, 30, 60)),
  default_buffer_minutes integer NOT NULL DEFAULT 10
    CHECK (default_buffer_minutes BETWEEN 0 AND 60),
  patient_change_cutoff_hours integer NOT NULL DEFAULT 6
    CHECK (patient_change_cutoff_hours BETWEEN 0 AND 72),
  max_patient_reschedules integer NOT NULL DEFAULT 2
    CHECK (max_patient_reschedules BETWEEN 0 AND 10),
  -- Configurable document rules (no fixed document-count limit)
  max_document_size_bytes bigint NOT NULL DEFAULT 10485760
    CHECK (max_document_size_bytes BETWEEN 1024 AND 52428800),
  allowed_document_mime_types text[] NOT NULL DEFAULT ARRAY[
    'application/pdf',
    'image/jpeg',
    'image/png'
  ]::text[],
  -- Nullable until hospital confirms exact post-consultation window.
  -- When NULL, doctor medical-record access is restricted to active care only (fail-safe).
  doctor_post_consult_access_days integer NULL
    CHECK (doctor_post_consult_access_days IS NULL OR doctor_post_consult_access_days >= 0),
  updated_by uuid NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hospital_settings_hours_valid CHECK (operating_end_time > operating_start_time)
);

-- 2. profiles (1:1 with auth.users; single 'admin' role in MVP)
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  role text NOT NULL CHECK (role IN ('patient', 'doctor', 'admin', 'receptionist')),
  email text NOT NULL,
  full_name text NOT NULL,
  phone text NULL,
  is_active boolean NOT NULL DEFAULT true,
  -- Read-only mirror synced server-side; source of truth is auth.users.email_confirmed_at
  email_verified_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX profiles_email_lower_uidx ON public.profiles (lower(email));
CREATE INDEX profiles_role_active_idx ON public.profiles (role, is_active);

-- 3. patients (independent records with MF-YYYY-000001; email nullable for Help Desk walk-ins)
CREATE TABLE public.patients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_code text NOT NULL UNIQUE DEFAULT private.next_patient_code(),
  full_legal_name text NOT NULL CHECK (length(trim(full_legal_name)) > 0),
  date_of_birth date NOT NULL CHECK (date_of_birth <= CURRENT_DATE),
  email text NULL,
  mobile_number text NOT NULL CHECK (length(trim(mobile_number)) > 0),
  gender text NULL,
  blood_group text NULL,
  address_line1 text NULL,
  address_line2 text NULL,
  city text NULL,
  state text NULL,
  postal_code text NULL,
  emergency_contact_name text NULL,
  emergency_contact_phone text NULL,
  is_email_notifications_enabled boolean NOT NULL DEFAULT false,
  -- Account deactivation never deletes medical records (Decision 15)
  is_active boolean NOT NULL DEFAULT true,
  deactivated_at timestamptz NULL,
  deactivated_by uuid NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  consent_version text NULL,
  consented_at timestamptz NULL,
  created_by uuid NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT patients_email_notif_requires_email
    CHECK (NOT is_email_notifications_enabled OR email IS NOT NULL)
);

CREATE INDEX patients_full_name_trgm_idx ON public.patients USING gin (lower(full_legal_name) gin_trgm_ops);
CREATE INDEX patients_mobile_idx ON public.patients (mobile_number);
CREATE INDEX patients_email_lower_idx ON public.patients (lower(email)) WHERE email IS NOT NULL;

-- 4. patient_account_access (supports family/dependent accounts with strict isolation)
CREATE TABLE public.patient_account_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  relationship text NOT NULL CHECK (
    relationship IN ('self', 'child', 'spouse', 'parent', 'guardian', 'other')
  ),
  authorization_type text NOT NULL DEFAULT 'self' CHECK (
    authorization_type IN ('self', 'guardian_minor', 'adult_authorized')
  ),
  is_primary boolean NOT NULL DEFAULT false,
  can_book boolean NOT NULL DEFAULT true,
  can_view_records boolean NOT NULL DEFAULT false,
  can_manage_documents boolean NOT NULL DEFAULT false,
  -- Hook for automatic guardian revocation at legally applicable adulthood transition.
  -- Populated only after hospital/legal rules are confirmed; no legal age is hardcoded.
  adulthood_transition_date date NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  granted_by uuid NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_by uuid NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  revoked_at timestamptz NULL,
  revocation_reason text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT patient_account_access_unique UNIQUE (profile_id, patient_id),
  CONSTRAINT patient_account_access_revocation_check
    CHECK ((status = 'active') OR (revoked_at IS NOT NULL))
);

CREATE INDEX patient_account_access_profile_idx ON public.patient_account_access (profile_id, status);
CREATE INDEX patient_account_access_patient_idx ON public.patient_account_access (patient_id, status);
CREATE INDEX patient_account_access_transition_idx
  ON public.patient_account_access (adulthood_transition_date)
  WHERE status = 'active' AND authorization_type = 'guardian_minor' AND adulthood_transition_date IS NOT NULL;

-- 5. departments
CREATE TABLE public.departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  slug text NOT NULL UNIQUE,
  description text NULL,
  is_active boolean NOT NULL DEFAULT true,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 6. doctor_applications (isolated from active doctors table — ADR-04)
CREATE TABLE public.doctor_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_email text NOT NULL,
  full_name text NOT NULL,
  phone text NOT NULL,
  department_id uuid NULL REFERENCES public.departments(id) ON DELETE RESTRICT,
  specialty text NOT NULL,
  qualifications text NOT NULL,
  license_number text NOT NULL,
  experience_years integer NOT NULL DEFAULT 0 CHECK (experience_years >= 0),
  bio text NULL,
  profile_photo_path text NULL,
  -- Optional proof paths MUST reside in a private storage bucket
  credential_proof_paths text[] NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'under_review', 'approved', 'rejected')
  ),
  reviewed_by uuid NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reviewed_at timestamptz NULL,
  review_notes text NULL,
  rejection_reason text NULL,
  created_doctor_id uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX doctor_applications_pending_email_uidx
  ON public.doctor_applications (lower(applicant_email))
  WHERE status IN ('pending', 'under_review');
CREATE INDEX doctor_applications_status_idx ON public.doctor_applications (status, created_at DESC);

-- 7. doctors
CREATE TABLE public.doctors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE RESTRICT,
  department_id uuid NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT,
  doctor_code text NOT NULL UNIQUE DEFAULT private.next_doctor_code(),
  specialty text NOT NULL,
  qualifications text NOT NULL,
  -- Hidden from public_doctors_view until hospital confirms disclosure policy
  license_number text NOT NULL UNIQUE,
  experience_years integer NOT NULL DEFAULT 0 CHECK (experience_years >= 0),
  bio text NULL,
  profile_photo_path text NULL,
  offered_durations_minutes integer[] NOT NULL DEFAULT ARRAY[15, 30]::integer[]
    CHECK (
      offered_durations_minutes <@ ARRAY[15, 30, 60]::integer[]
      AND cardinality(offered_durations_minutes) >= 1
    ),
  buffer_minutes integer NOT NULL DEFAULT 10 CHECK (buffer_minutes BETWEEN 0 AND 60),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deactivated')),
  accepts_bookings boolean NOT NULL DEFAULT true,
  deactivated_at timestamptz NULL,
  deactivated_by uuid NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  deactivation_reason text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT doctors_deactivation_check
    CHECK ((status = 'active') OR (accepts_bookings = false AND deactivated_at IS NOT NULL))
);

CREATE INDEX doctors_dept_status_idx ON public.doctors (department_id, status, accepts_bookings);

ALTER TABLE public.doctor_applications
  ADD CONSTRAINT doctor_applications_created_doctor_fk
  FOREIGN KEY (created_doctor_id) REFERENCES public.doctors(id) ON DELETE RESTRICT;

-- 8. doctor_profile_change_requests
-- Registration number, qualifications, and specialization require Admin approval.
CREATE TABLE public.doctor_profile_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id uuid NOT NULL REFERENCES public.doctors(id) ON DELETE RESTRICT,
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  proposed_license_number text NULL,
  proposed_qualifications text NULL,
  proposed_specialty text NULL,
  reason text NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reviewed_at timestamptz NULL,
  review_notes text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT doctor_change_request_non_empty CHECK (
    proposed_license_number IS NOT NULL
    OR proposed_qualifications IS NOT NULL
    OR proposed_specialty IS NOT NULL
  )
);

CREATE INDEX doctor_profile_change_requests_status_idx
  ON public.doctor_profile_change_requests (status, created_at DESC);

-- 9. doctor_schedules (non-overlapping active recurring windows)
CREATE TABLE public.doctor_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id uuid NOT NULL REFERENCES public.doctors(id) ON DELETE RESTRICT,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time time NOT NULL,
  end_time time NOT NULL CHECK (end_time > start_time),
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  effective_until date NULL CHECK (effective_until IS NULL OR effective_until >= effective_from),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT no_overlapping_doctor_schedules EXCLUDE USING gist (
    doctor_id WITH =,
    day_of_week WITH =,
    daterange(effective_from, COALESCE(effective_until, 'infinity'::date), '[]') WITH &&,
    int4range(
      (EXTRACT(EPOCH FROM start_time))::integer,
      (EXTRACT(EPOCH FROM end_time))::integer,
      '[)'
    ) WITH &&
  ) WHERE (is_active = true)
);

CREATE INDEX doctor_schedules_lookup_idx ON public.doctor_schedules (doctor_id, day_of_week, is_active);

-- 10. doctor_unavailability (doctor leave/breaks/blocks + hospital-wide holidays where doctor_id IS NULL)
CREATE TABLE public.doctor_unavailability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id uuid NULL REFERENCES public.doctors(id) ON DELETE RESTRICT,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  type text NOT NULL CHECK (type IN ('leave', 'holiday', 'blocked', 'emergency', 'break')),
  reason text NULL,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  cancelled_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX doctor_unavailability_gist_idx
  ON public.doctor_unavailability USING gist (doctor_id, tstzrange(starts_at, ends_at, '[)'))
  WHERE cancelled_at IS NULL AND doctor_id IS NOT NULL;
CREATE INDEX doctor_unavailability_holidays_idx
  ON public.doctor_unavailability USING gist (tstzrange(starts_at, ends_at, '[)'))
  WHERE cancelled_at IS NULL AND doctor_id IS NULL;

-- 11. appointments (trigger-maintained blocked_range + dual independent exclusion constraints)
CREATE TABLE public.appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_code text NOT NULL UNIQUE DEFAULT private.next_appointment_code(),
  patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  doctor_id uuid NOT NULL REFERENCES public.doctors(id) ON DELETE RESTRICT,
  department_id uuid NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT,
  slot_start timestamptz NOT NULL,
  slot_end timestamptz NOT NULL CHECK (slot_end > slot_start),
  duration_minutes integer NOT NULL CHECK (duration_minutes IN (15, 30, 60)),
  buffer_minutes_snapshot integer NOT NULL DEFAULT 10 CHECK (buffer_minutes_snapshot BETWEEN 0 AND 60),
  -- Trigger-maintained (NOT GENERATED) because timestamptz + interval is STABLE in PostgreSQL
  blocked_range tstzrange NOT NULL,
  -- 'rescheduled' is an internal DB state on superseded rows (C-01).
  -- Main patient-facing statuses: confirmed, checked_in, in_consultation, completed, cancelled, no_show.
  status text NOT NULL DEFAULT 'confirmed' CHECK (
    status IN (
      'confirmed',
      'checked_in',
      'in_consultation',
      'completed',
      'cancelled',
      'no_show',
      'rescheduled'
    )
  ),
  booking_source text NOT NULL CHECK (booking_source IN ('patient_portal', 'helpdesk', 'admin')),
  reason_for_visit text NULL,
  booked_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  -- Reschedule chain tracking (max 2 patient-initiated reschedules across entire original chain)
  original_appointment_id uuid NULL REFERENCES public.appointments(id) ON DELETE RESTRICT,
  patient_reschedule_count integer NOT NULL DEFAULT 0 CHECK (patient_reschedule_count >= 0),
  rescheduled_from_id uuid NULL UNIQUE REFERENCES public.appointments(id) ON DELETE RESTRICT,
  rescheduled_to_id uuid NULL UNIQUE REFERENCES public.appointments(id) ON DELETE RESTRICT,
  requires_reassignment boolean NOT NULL DEFAULT false,
  reassignment_resolved_at timestamptz NULL,
  cancelled_at timestamptz NULL,
  cancelled_by uuid NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  cancelled_by_role text NULL,
  cancellation_reason text NULL,
  idempotency_key text NULL,
  request_fingerprint text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT appointments_blocked_range_valid CHECK (
    lower(blocked_range) = slot_start
    AND upper(blocked_range) >= slot_end
    AND lower_inc(blocked_range)
    AND NOT upper_inc(blocked_range)
    AND NOT isempty(blocked_range)
  ),
  CONSTRAINT appointments_duration_matches_range CHECK (
    slot_end = slot_start + make_interval(mins => duration_minutes)
  ),
  -- Independent Constraint 1: Doctor cannot have overlapping appointments INCLUDING buffer
  CONSTRAINT no_overlapping_doctor_appointments EXCLUDE USING gist (
    doctor_id WITH =,
    blocked_range WITH &&
  ) WHERE (status IN ('confirmed', 'checked_in', 'in_consultation')),
  -- Independent Constraint 2: Actual patient_id cannot have overlapping confirmed appointments
  -- even across different doctors (uses actual visit window, NOT doctor buffer)
  CONSTRAINT no_overlapping_patient_appointments EXCLUDE USING gist (
    patient_id WITH =,
    tstzrange(slot_start, slot_end, '[)') WITH &&
  ) WHERE (status IN ('confirmed', 'checked_in', 'in_consultation'))
);

CREATE UNIQUE INDEX appointments_booked_by_idempotency_idx
  ON public.appointments (booked_by, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX appointments_doctor_slot_idx
  ON public.appointments (doctor_id, slot_start)
  WHERE status IN ('confirmed', 'checked_in', 'in_consultation');
CREATE INDEX appointments_patient_slot_idx ON public.appointments (patient_id, slot_start DESC);
CREATE INDEX appointments_status_slot_idx ON public.appointments (status, slot_start);
CREATE INDEX appointments_reassignment_idx
  ON public.appointments (requires_reassignment)
  WHERE requires_reassignment = true AND reassignment_resolved_at IS NULL;
CREATE INDEX appointments_chain_idx
  ON public.appointments (original_appointment_id)
  WHERE original_appointment_id IS NOT NULL;

-- Maintain blocked_range on EVERY INSERT or UPDATE (buffer enforced across all write paths)
CREATE OR REPLACE FUNCTION private.compute_appointment_blocked_range()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.blocked_range := pg_catalog.tstzrange(
    NEW.slot_start,
    NEW.slot_end + pg_catalog.make_interval(mins => NEW.buffer_minutes_snapshot),
    '[)'
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.compute_appointment_blocked_range() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_appointments_blocked_range
  BEFORE INSERT OR UPDATE OF slot_start, slot_end, buffer_minutes_snapshot
  ON public.appointments
  FOR EACH ROW
  EXECUTE FUNCTION private.compute_appointment_blocked_range();

-- 12. appointment_events (append-only lifecycle ledger)
CREATE TABLE public.appointment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES public.appointments(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (
    event_type IN (
      'confirmed',
      'rescheduled',
      'cancelled',
      'checked_in',
      'in_consultation',
      'completed',
      'no_show',
      'reassignment_flagged',
      'reassignment_resolved',
      'replacement_proposed',
      'replacement_accepted',
      'replacement_rejected',
      'note_added'
    )
  ),
  from_status text NULL,
  to_status text NULL,
  actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_role text NOT NULL,
  reason text NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX appointment_events_appt_idx ON public.appointment_events (appointment_id, created_at ASC);

CREATE TRIGGER trg_appointment_events_immutable
  BEFORE UPDATE OR DELETE ON public.appointment_events
  FOR EACH ROW
  EXECUTE FUNCTION private.prevent_mutation();

-- 13. resolution_tasks (doctor leave/deactivation Admin resolution + replacement proposals)
CREATE TABLE public.resolution_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES public.appointments(id) ON DELETE RESTRICT,
  trigger_type text NOT NULL CHECK (trigger_type IN ('doctor_deactivated', 'doctor_leave', 'hospital_holiday')),
  status text NOT NULL DEFAULT 'open' CHECK (
    status IN (
      'open',
      'proposal_pending_patient',
      'accepted',
      'rejected_needs_manual_assist',
      'resolved_cancelled',
      'resolved_rescheduled'
    )
  ),
  proposed_doctor_id uuid NULL REFERENCES public.doctors(id) ON DELETE RESTRICT,
  proposed_slot_start timestamptz NULL,
  proposed_duration_minutes integer NULL CHECK (
    proposed_duration_minutes IS NULL OR proposed_duration_minutes IN (15, 30, 60)
  ),
  admin_confirmed_by uuid NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  admin_confirmed_at timestamptz NULL,
  patient_responded_at timestamptz NULL,
  patient_response_note text NULL,
  assigned_to uuid NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  resolved_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX resolution_tasks_status_idx ON public.resolution_tasks (status, created_at ASC);
CREATE INDEX resolution_tasks_appt_idx ON public.resolution_tasks (appointment_id);

-- 14. documents (private storage metadata; soft removal does NOT permanently delete)
CREATE TABLE public.documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  appointment_id uuid NULL REFERENCES public.appointments(id) ON DELETE RESTRICT,
  uploaded_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  uploaded_by_role text NOT NULL,
  document_source text NOT NULL DEFAULT 'patient_history' CHECK (
    document_source IN ('patient_history', 'consultation', 'administrative')
  ),
  category text NOT NULL CHECK (
    category IN ('prescription', 'lab_report', 'imaging', 'referral', 'other')
  ),
  title text NOT NULL,
  original_filename text NOT NULL,
  storage_bucket text NOT NULL DEFAULT 'patient-documents',
  storage_path text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  file_size_bytes bigint NOT NULL CHECK (file_size_bytes > 0),
  sha256_checksum text NULL,
  upload_status text NOT NULL DEFAULT 'pending' CHECK (
    upload_status IN ('pending', 'verified', 'rejected', 'archived')
  ),
  removed_at timestamptz NULL,
  removed_by uuid NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX documents_patient_idx ON public.documents (patient_id, created_at DESC);
CREATE INDEX documents_appt_idx ON public.documents (appointment_id) WHERE appointment_id IS NOT NULL;
CREATE INDEX documents_status_idx ON public.documents (upload_status);

-- 15. notifications (transactional outbox — email only MVP; English only MVP)
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key text NOT NULL UNIQUE,
  channel text NOT NULL DEFAULT 'email' CHECK (channel IN ('email')),
  template_key text NOT NULL,
  recipient_email text NOT NULL,
  recipient_profile_id uuid NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  patient_id uuid NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  appointment_id uuid NULL REFERENCES public.appointments(id) ON DELETE RESTRICT,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  scheduled_for timestamptz NOT NULL DEFAULT now(),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'processing', 'sent', 'delivered', 'bounced', 'failed', 'cancelled')
  ),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 10),
  provider_message_id text NULL,
  last_webhook_event_id text NULL,
  last_provider_event_at timestamptz NULL,
  last_error text NULL,
  lock_token uuid NULL,
  locked_at timestamptz NULL,
  sent_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX notifications_pending_poll_idx
  ON public.notifications (next_attempt_at)
  WHERE status = 'pending';
CREATE INDEX notifications_stale_lock_idx
  ON public.notifications (locked_at)
  WHERE status = 'processing';
CREATE INDEX notifications_appt_status_idx
  ON public.notifications (appointment_id, status)
  WHERE appointment_id IS NOT NULL;
CREATE UNIQUE INDEX notifications_provider_msg_uidx
  ON public.notifications (provider_message_id)
  WHERE provider_message_id IS NOT NULL;

-- 16. audit_logs (append-only; includes patient_id for document access auditing — C-02)
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_role text NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid NULL,
  patient_id uuid NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  summary text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address inet NULL,
  user_agent text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_logs_created_idx ON public.audit_logs (created_at DESC);
CREATE INDEX audit_logs_entity_idx ON public.audit_logs (entity_type, entity_id);
CREATE INDEX audit_logs_patient_idx ON public.audit_logs (patient_id, created_at DESC) WHERE patient_id IS NOT NULL;
CREATE INDEX audit_logs_actor_idx ON public.audit_logs (actor_id, created_at DESC);
CREATE INDEX audit_logs_action_idx ON public.audit_logs (action, created_at DESC);

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION private.prevent_mutation();

-- Attach updated_at triggers
CREATE TRIGGER trg_hospital_settings_updated_at BEFORE UPDATE ON public.hospital_settings
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER trg_patients_updated_at BEFORE UPDATE ON public.patients
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER trg_patient_account_access_updated_at BEFORE UPDATE ON public.patient_account_access
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER trg_departments_updated_at BEFORE UPDATE ON public.departments
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER trg_doctor_applications_updated_at BEFORE UPDATE ON public.doctor_applications
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER trg_doctors_updated_at BEFORE UPDATE ON public.doctors
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER trg_doctor_profile_change_requests_updated_at BEFORE UPDATE ON public.doctor_profile_change_requests
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER trg_doctor_schedules_updated_at BEFORE UPDATE ON public.doctor_schedules
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER trg_appointments_updated_at BEFORE UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER trg_resolution_tasks_updated_at BEFORE UPDATE ON public.resolution_tasks
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER trg_documents_updated_at BEFORE UPDATE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER trg_notifications_updated_at BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
