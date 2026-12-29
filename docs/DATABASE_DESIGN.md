# MediFlow — Database Design

> **Engine:** PostgreSQL 15+ (Supabase)
> **Extensions Required:** `pgcrypto`, `btree_gist`, `pg_cron`, `pg_net` *(enabled via migrations in controlled schemas)*
> **Status:** Proposed Logical & Physical Schema — **Patient identity fields remain provisional pending client sign-off.**

---

## 1. Design Conventions

- **Primary Keys:** `uuid` (`gen_random_uuid()`) for all entity tables; avoids sequential ID enumeration attacks.
- **Public Patient Identifier:** Separate human-readable unique `patient_code` (e.g., `MF-2026-000123`) generated via PostgreSQL `SEQUENCE` inside the registration/profile creation transaction. Format pending client approval.
- **Timestamps:** All timestamps are `timestamptz` stored in **UTC**. Hospital display timezone (`Asia/Kolkata` by default) is applied in UI/email rendering and schedule expansion.
- **Enumerations:** PostgreSQL `ENUM` types (or `text` with `CHECK` constraints — `CHECK` constraints are used where future value additions must be low-friction in migrations).
- **Soft State vs Deletion:** Clinical, appointment, document, notification, and audit records are **never hard-deleted** by normal workflows. Use explicit lifecycle statuses (`deactivated`, `cancelled`, `archived`, `rescheduled`).
- **Naming:** `snake_case` tables (plural) and columns; explicit index/constraint names.
- **Single-Hospital Model:** No `tenant_id` column (ADR-01).

---

## 2. Entity-Relationship Overview

```mermaid
erDiagram
    AUTH_USERS ||--|| PROFILES : "1:1 identity"
    PROFILES ||--o| PATIENTS : "patient role"
    PROFILES ||--o| DOCTORS : "doctor role"
    PROFILES ||--o{ DOCTOR_APPLICATIONS : "reviews (admin)"
    DEPARTMENTS ||--o{ DOCTORS : "employs"
    DEPARTMENTS ||--o{ DOCTOR_APPLICATIONS : "requested dept"
    DOCTORS ||--o{ DOCTOR_SCHEDULES : "weekly template"
    DOCTORS ||--o{ DOCTOR_UNAVAILABILITY : "leave/holidays"
    PATIENTS ||--o{ APPOINTMENTS : "books"
    DOCTORS ||--o{ APPOINTMENTS : "assigned"
    APPOINTMENTS ||--o| APPOINTMENTS : "rescheduled_from"
    APPOINTMENTS ||--o{ APPOINTMENT_EVENTS : "immutable history"
    PATIENTS ||--o{ DOCUMENTS : "owns"
    APPOINTMENTS ||--o{ DOCUMENTS : "optional link"
    PATIENTS ||--o{ SUPPORT_TICKETS : "concerns"
    APPOINTMENTS ||--o{ SUPPORT_TICKETS : "optional link"
    SUPPORT_TICKETS ||--o{ SUPPORT_TICKET_MESSAGES : "correspondence"
    APPOINTMENTS ||--o{ NOTIFICATIONS : "triggers"
    SUPPORT_TICKETS ||--o{ NOTIFICATIONS : "triggers"
    PROFILES ||--o{ AUDIT_LOGS : "actor"
```

### Table Inventory

**Core Requested Tables (12):**
1. `profiles`
2. `patients`
3. `departments`
4. `doctors`
5. `doctor_schedules`
6. `doctor_unavailability`
7. `appointments`
8. `appointment_events`
9. `documents`
10. `support_tickets`
11. `notifications`
12. `audit_logs`

**Justified Supporting Tables (2):**
13. `doctor_applications` — Keeps unapproved onboarding applicants completely isolated from active `doctors` and public scheduling queries (ADR-04).
14. `support_ticket_messages` — Captures help desk internal notes and outbound email correspondence per ticket without overwriting ticket state.

*(Optional configuration table in Phase 3: `hospital_settings` for timezone, booking lead time, cancellation cutoff, and holiday defaults — single-row table.)*

---

## 3. Detailed Table Definitions

### 3.1 `profiles`
Links 1:1 with `auth.users`. Holds trusted application role and basic account status.

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `uuid` | PK, FK → `auth.users(id)` ON DELETE RESTRICT |
| `role` | `text` | NOT NULL, `CHECK (role IN ('patient','doctor','admin','receptionist'))` |
| `email` | `text` | NOT NULL, lowercase normalized (synced from Auth) |
| `full_name` | `text` | NOT NULL |
| `phone` | `text` | Nullable *(confirm format/requirement with client)* |
| `is_active` | `boolean` | NOT NULL DEFAULT `true` |
| `email_verified_at` | `timestamptz` | Nullable; synced server-side from `auth.users` |
| `created_at` | `timestamptz` | NOT NULL DEFAULT `now()` |
| `updated_at` | `timestamptz` | NOT NULL DEFAULT `now()` |

- **Indexes:** Unique index on `lower(email)`, index on `(role, is_active)`.
- **Security Note:** Source of truth for email verification is `auth.users.email_confirmed_at`; `profiles.email_verified_at` is a read-only server-maintained mirror. Enforce **both** column-level `UPDATE` grants (`GRANT UPDATE (full_name, phone)`) **and** a `BEFORE UPDATE` trigger blocking changes to `role`, `is_active`, `email`, and `email_verified_at`. Auth `AFTER INSERT` trigger unconditionally sets `role = 'patient'`, ignoring `raw_user_meta_data`.

### 3.2 `patients`
Stores patient-specific profile and internal identifier. **Fields marked *(Provisional)* require client confirmation before Phase 3 migration.**

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `uuid` | PK, DEFAULT `gen_random_uuid()` |
| `profile_id` | `uuid` | UNIQUE, Nullable *(only if walk-in/no-email patients are approved later)*, FK → `profiles(id)` |
| `patient_code` | `text` | UNIQUE, NOT NULL — generated via sequence (e.g., `MF-2026-000123`) *(format provisional)* |
| `date_of_birth` | `date` | Nullable *(Provisional: required vs optional)* |
| `gender` | `text` | Nullable *(Provisional: enum values TBD)* |
| `blood_group` | `text` | Nullable *(Provisional)* |
| `address_line1` | `text` | Nullable *(Provisional)* |
| `address_line2` | `text` | Nullable *(Provisional)* |
| `city` | `text` | Nullable *(Provisional)* |
| `state` | `text` | Nullable *(Provisional)* |
| `postal_code` | `text` | Nullable *(Provisional)* |
| `emergency_contact_name` | `text` | Nullable *(Provisional)* |
| `emergency_contact_phone` | `text` | Nullable *(Provisional)* |
| `consent_version` | `text` | Nullable *(tracks DPDP privacy notice acceptance)* |
| `consented_at` | `timestamptz` | Nullable |
| `created_by` | `uuid` | Nullable FK → `profiles(id)` (self or receptionist/admin) |
| `created_at` | `timestamptz` | NOT NULL DEFAULT `now()` |
| `updated_at` | `timestamptz` | NOT NULL DEFAULT `now()` |

> **Important:** Government identity numbers (e.g., Aadhaar/PAN) are **intentionally omitted** until the hospital's legal team confirms lawful basis, encryption design, and retention rules.

- **Indexes:** Unique on `patient_code`, unique on `profile_id` (where not null), trigram (`pg_trgm`) or B-tree prefix index on `lower(full_name)` (on `profiles`) & `patient_code` for Help Desk lookup.

### 3.3 `departments`

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `uuid` | PK, DEFAULT `gen_random_uuid()` |
| `name` | `text` | UNIQUE, NOT NULL |
| `slug` | `text` | UNIQUE, NOT NULL |
| `description` | `text` | Nullable |
| `is_active` | `boolean` | NOT NULL DEFAULT `true` |
| `display_order` | `integer` | NOT NULL DEFAULT `0` |
| `created_at` | `timestamptz` | NOT NULL DEFAULT `now()` |
| `updated_at` | `timestamptz` | NOT NULL DEFAULT `now()` |

### 3.4 `doctor_applications` *(Supporting Table)*
Stores onboarding submissions prior to Admin approval/rejection.

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `uuid` | PK, DEFAULT `gen_random_uuid()` |
| `applicant_email` | `text` | NOT NULL |
| `full_name` | `text` | NOT NULL |
| `phone` | `text` | NOT NULL |
| `department_id` | `uuid` | Nullable FK → `departments(id)` |
| `specialty` | `text` | NOT NULL |
| `qualifications` | `text` | NOT NULL |
| `license_number` | `text` | NOT NULL *(e.g., NMC / State Medical Council reg no.)* |
| `experience_years` | `integer` | `CHECK (experience_years >= 0)` |
| `bio` | `text` | Nullable |
| `status` | `text` | NOT NULL DEFAULT `'pending'`, `CHECK (status IN ('pending','under_review','approved','rejected'))` |
| `reviewed_by` | `uuid` | Nullable FK → `profiles(id)` |
| `reviewed_at` | `timestamptz` | Nullable |
| `review_notes` | `text` | Nullable |
| `rejection_reason` | `text` | Nullable |
| `created_doctor_id` | `uuid` | Nullable FK → `doctors(id)` (populated upon approval) |
| `created_at` | `timestamptz` | NOT NULL DEFAULT `now()` |
| `updated_at` | `timestamptz` | NOT NULL DEFAULT `now()` |

- **Indexes:** Partial unique index on `lower(applicant_email) WHERE status IN ('pending','under_review')`; index on `(status, created_at DESC)`.

### 3.5 `doctors`
Active and deactivated hospital doctors. Every doctor row originates from either direct Admin creation or an approved `doctor_applications` row.

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `uuid` | PK, DEFAULT `gen_random_uuid()` |
| `profile_id` | `uuid` | UNIQUE, NOT NULL, FK → `profiles(id)` ON DELETE RESTRICT |
| `department_id` | `uuid` | NOT NULL, FK → `departments(id)` ON DELETE RESTRICT |
| `doctor_code` | `text` | UNIQUE, NOT NULL (e.g., `DR-0042` — *example format provisional*) |
| `specialty` | `text` | NOT NULL |
| `qualifications` | `text` | NOT NULL |
| `license_number` | `text` | UNIQUE, NOT NULL |
| `bio` | `text` | Nullable |
| `consultation_duration_minutes` | `integer` | NOT NULL DEFAULT `20` *(proposed default; confirm per Q6)*, `CHECK (consultation_duration_minutes BETWEEN 5 AND 180)` |
| `buffer_minutes` | `integer` | NOT NULL DEFAULT `0`, `CHECK (buffer_minutes BETWEEN 0 AND 60)` |
| `status` | `text` | NOT NULL DEFAULT `'active'`, `CHECK (status IN ('active','deactivated'))` |
| `accepts_bookings` | `boolean` | NOT NULL DEFAULT `true` |
| `deactivated_at` | `timestamptz` | Nullable |
| `deactivated_by` | `uuid` | Nullable FK → `profiles(id)` |
| `deactivation_reason` | `text` | Nullable |
| `created_at` | `timestamptz` | NOT NULL DEFAULT `now()` |
| `updated_at` | `timestamptz` | NOT NULL DEFAULT `now()` |

- **Constraints:** `CHECK ((status = 'active') OR (accepts_bookings = false AND deactivated_at IS NOT NULL))`.
- **Indexes:** Index on `(department_id, status, accepts_bookings)`.

### 3.6 `doctor_schedules`
Recurring weekly availability windows in the hospital's local timezone (`Asia/Kolkata`).

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `uuid` | PK, DEFAULT `gen_random_uuid()` |
| `doctor_id` | `uuid` | NOT NULL, FK → `doctors(id)` ON DELETE RESTRICT |
| `day_of_week` | `smallint` | NOT NULL, `CHECK (day_of_week BETWEEN 0 AND 6)` (0 = Sunday) |
| `start_time` | `time` | NOT NULL |
| `end_time` | `time` | NOT NULL, `CHECK (end_time > start_time)` |
| `slot_duration_minutes` | `integer` | Nullable (overrides doctor default if set), `CHECK (slot_duration_minutes BETWEEN 5 AND 180)` |
| `effective_from` | `date` | NOT NULL DEFAULT `CURRENT_DATE` |
| `effective_until` | `date` | Nullable, `CHECK (effective_until IS NULL OR effective_until >= effective_from)` |
| `is_active` | `boolean` | NOT NULL DEFAULT `true` |
| `created_at` | `timestamptz` | NOT NULL DEFAULT `now()` |
| `updated_at` | `timestamptz` | NOT NULL DEFAULT `now()` |

- **Overlap Protection:** Enforce non-overlapping active recurring windows with `btree_gist` over `(doctor_id, day_of_week, daterange(effective_from, COALESCE(effective_until, 'infinity'::date), '[]'), int4range(EXTRACT(EPOCH FROM start_time)::int, EXTRACT(EPOCH FROM end_time)::int, '[)')) WHERE (is_active = true)`. Never hard-delete historical windows; deactivate with `is_active = false` or set `effective_until`.
- **Indexes:** Index on `(doctor_id, day_of_week, is_active)`.

### 3.7 `doctor_unavailability`
Covers doctor leave, conferences, emergency blocks, and hospital-wide holidays (`doctor_id IS NULL` represents a hospital-wide holiday).

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `uuid` | PK, DEFAULT `gen_random_uuid()` |
| `doctor_id` | `uuid` | Nullable FK → `doctors(id)` (`NULL` = hospital-wide holiday) |
| `starts_at` | `timestamptz` | NOT NULL |
| `ends_at` | `timestamptz` | NOT NULL, `CHECK (ends_at > starts_at)` |
| `type` | `text` | NOT NULL, `CHECK (type IN ('leave','holiday','blocked','emergency'))` |
| `reason` | `text` | Nullable (internal visibility; public UI shows generic "Unavailable") |
| `created_by` | `uuid` | NOT NULL, FK → `profiles(id)` |
| `cancelled_at` | `timestamptz` | Nullable *(soft-cancel leave/holiday instead of hard-deleting to preserve history)* |
| `created_at` | `timestamptz` | NOT NULL DEFAULT `now()` |

- **Indexes:** GiST index on `(doctor_id, tstzrange(starts_at, ends_at, '[)'))` and partial index for hospital holidays (`WHERE doctor_id IS NULL`).

### 3.8 `appointments`
Central scheduling table with **database-level double-booking protection**.

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `uuid` | PK, DEFAULT `gen_random_uuid()` |
| `appointment_code` | `text` | UNIQUE, NOT NULL (e.g., `APT-2026-000841` — *example format provisional*) |
| `patient_id` | `uuid` | NOT NULL, FK → `patients(id)` ON DELETE RESTRICT |
| `doctor_id` | `uuid` | NOT NULL, FK → `doctors(id)` ON DELETE RESTRICT |
| `department_id` | `uuid` | NOT NULL, FK → `departments(id)` (snapshot at booking time) |
| `slot_start` | `timestamptz` | NOT NULL |
| `slot_end` | `timestamptz` | NOT NULL, `CHECK (slot_end > slot_start)` |
| `buffer_minutes_snapshot` | `integer` | NOT NULL DEFAULT `0`, `CHECK (buffer_minutes_snapshot BETWEEN 0 AND 60)` *(provisional pending Q6 — ADR-10)* |
| `blocked_range` | `tstzrange` | NOT NULL — **trigger-maintained** column *(NOT `GENERATED`, because `timestamptz + interval` is `STABLE`, not `IMMUTABLE`, in PostgreSQL!)*. Maintained by `BEFORE INSERT OR UPDATE` trigger as `tstzrange(slot_start, slot_end + make_interval(mins => buffer_minutes_snapshot), '[)')`, with `CHECK (lower(blocked_range) = slot_start AND upper(blocked_range) >= slot_end AND lower_inc(blocked_range) AND NOT upper_inc(blocked_range))`. |
| `status` | `text` | NOT NULL DEFAULT `'confirmed'`, `CHECK (status IN ('confirmed','checked_in','in_consultation','completed','cancelled','no_show','rescheduled'))` *(operational states conditional on Q10)* |
| `booking_source` | `text` | NOT NULL, `CHECK (booking_source IN ('patient_portal','helpdesk','admin'))` |
| `reason_for_visit` | `text` | Nullable *(brief non-sensitive booking note)* |
| `booked_by` | `uuid` | NOT NULL, FK → `profiles(id)` |
| `rescheduled_from_id` | `uuid` | Nullable UNIQUE FK → `appointments(id)` |
| `rescheduled_to_id` | `uuid` | Nullable UNIQUE FK → `appointments(id)` |
| `requires_reassignment` | `boolean` | NOT NULL DEFAULT `false` *(set when doctor is deactivated, schedule shrinks, or leave/holiday conflicts)* |
| `reassignment_resolved_at` | `timestamptz` | Nullable *(set when rescheduled/cancelled to clear active reassignment queue while preserving flag history)* |
| `cancelled_at` | `timestamptz` | Nullable |
| `cancelled_by` | `uuid` | Nullable FK → `profiles(id)` |
| `cancelled_by_role` | `text` | Nullable |
| `cancellation_reason` | `text` | Nullable |
| `idempotency_key` | `text` | Nullable *(uniquely scoped per `(booked_by, idempotency_key)` — ADR-13)* |
| `request_fingerprint` | `text` | Nullable *(SHA-256 of canonical `doctor_id|patient_id|slot_start` to detect mismatched key reuse)* |
| `created_at` | `timestamptz` | NOT NULL DEFAULT `now()` |
| `updated_at` | `timestamptz` | NOT NULL DEFAULT `now()` |

#### Critical Concurrency Constraint

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE appointments
  ADD CONSTRAINT no_overlapping_doctor_appointments
  EXCLUDE USING gist (
    doctor_id WITH =,
    blocked_range WITH &&   -- equals tstzrange(slot_start, slot_end + buffer_minutes_snapshot, '[)')
  )
  WHERE (status IN ('confirmed', 'checked_in', 'in_consultation'));
```

- **Why this works:** Even if 50 users send simultaneous booking or rescheduling requests for the exact same doctor and overlapping window (including any snapshotted consultation buffer per `ADR-10`), PostgreSQL enforces the GiST exclusion index atomically at commit time. Exactly one transaction succeeds; the remaining 49 fail cleanly with SQLSTATE `23P01` (`exclusion_violation`), mapped to `SLOT_UNAVAILABLE` + alternative slot suggestions.
- **Scoped Idempotency Index (`ADR-13`):**
  ```sql
  CREATE UNIQUE INDEX appointments_booked_by_idempotency_idx
    ON appointments (booked_by, idempotency_key)
    WHERE idempotency_key IS NOT NULL;
  ```
- **Patient self-overlap constraint *(Provisional — depends on Q3 & Q20)*:**
  If single-patient-per-account is confirmed and patients may not hold overlapping visits, enforce:
  ```sql
  ALTER TABLE appointments
    ADD CONSTRAINT no_overlapping_patient_appointments
    EXCLUDE USING gist (
      patient_id WITH =,
      tstzrange(slot_start, slot_end, '[)') WITH &&
    )
    WHERE (status IN ('confirmed', 'checked_in', 'in_consultation'));
  ```
  *(Note: revisit/remove if family/dependent bookings share one `patient_id` or concurrent diagnostics are required.)*
- **Indexes:**
  - `(doctor_id, slot_start)` WHERE `status IN ('confirmed','checked_in','in_consultation')`
  - `(patient_id, slot_start DESC)`
  - `(status, slot_start)`
  - `(requires_reassignment)` WHERE `requires_reassignment = true AND reassignment_resolved_at IS NULL`

### 3.9 `appointment_events`
Append-only lifecycle ledger preserving full appointment history.

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `uuid` | PK, DEFAULT `gen_random_uuid()` |
| `appointment_id` | `uuid` | NOT NULL, FK → `appointments(id)` ON DELETE RESTRICT |
| `event_type` | `text` | NOT NULL (`confirmed`, `rescheduled`, `cancelled`, `checked_in`, `in_consultation`, `completed`, `no_show`, `reassignment_flagged`, `reassignment_resolved`, `note_added`) |
| `from_status` | `text` | Nullable |
| `to_status` | `text` | Nullable |
| `actor_id` | `uuid` | NOT NULL, FK → `profiles(id)` |
| `actor_role` | `text` | NOT NULL |
| `reason` | `text` | Nullable |
| `metadata` | `jsonb` | NOT NULL DEFAULT `'{}'::jsonb` *(no unnecessary PHI)* |
| `created_at` | `timestamptz` | NOT NULL DEFAULT `now()` |

- **Indexes:** `(appointment_id, created_at ASC)`.

### 3.10 `documents`
Metadata for files stored in the private `patient-documents` Supabase Storage bucket.

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `uuid` | PK, DEFAULT `gen_random_uuid()` |
| `patient_id` | `uuid` | NOT NULL, FK → `patients(id)` ON DELETE RESTRICT |
| `appointment_id` | `uuid` | Nullable, FK → `appointments(id)` ON DELETE SET NULL |
| `uploaded_by` | `uuid` | NOT NULL, FK → `profiles(id)` |
| `uploaded_by_role` | `text` | NOT NULL |
| `category` | `text` | NOT NULL, `CHECK (category IN ('prescription','lab_report','imaging','referral','id_document','other'))` *(confirm categories with client)* |
| `title` | `text` | NOT NULL |
| `original_filename` | `text` | NOT NULL (sanitized for display) |
| `storage_bucket` | `text` | NOT NULL DEFAULT `'patient-documents'` |
| `storage_path` | `text` | UNIQUE, NOT NULL (`patients/<patient_id>/<document_id>/<sanitized_name>`) |
| `mime_type` | `text` | NOT NULL, `CHECK (mime_type IN ('application/pdf','image/jpeg','image/png','image/webp'))` |
| `file_size_bytes` | `bigint` | NOT NULL, `CHECK (file_size_bytes > 0 AND file_size_bytes <= 10485760)` |
| `sha256_checksum` | `text` | Nullable (populated on finalized upload for integrity) |
| `upload_status` | `text` | NOT NULL DEFAULT `'pending'`, `CHECK (upload_status IN ('pending','verified','rejected','archived'))` |
| `created_at` | `timestamptz` | NOT NULL DEFAULT `now()` |
| `archived_at` | `timestamptz` | Nullable |

- **Indexes:** `(patient_id, created_at DESC)`, `(appointment_id)` WHERE not null, `(upload_status)`.

### 3.11 `support_tickets`
Help Desk support request tracking.

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `uuid` | PK, DEFAULT `gen_random_uuid()` |
| `ticket_code` | `text` | UNIQUE, NOT NULL (e.g., `HD-2026-000105`) |
| `patient_id` | `uuid` | Nullable FK → `patients(id)` (nullable for pre-registration inquiries) |
| `appointment_id` | `uuid` | Nullable FK → `appointments(id)` |
| `category` | `text` | NOT NULL (`booking_help`, `reschedule`, `cancellation`, `account_issue`, `document_help`, `doctor_unavailable`, `general`) |
| `priority` | `text` | NOT NULL DEFAULT `'normal'`, `CHECK (priority IN ('low','normal','high','urgent'))` |
| `status` | `text` | NOT NULL DEFAULT `'open'`, `CHECK (status IN ('open','in_progress','waiting_on_patient','resolved','closed'))` |
| `subject` | `text` | NOT NULL |
| `summary` | `text` | Nullable |
| `assigned_to` | `uuid` | Nullable FK → `profiles(id)` |
| `created_by` | `uuid` | NOT NULL, FK → `profiles(id)` |
| `resolved_at` | `timestamptz` | Nullable |
| `created_at` | `timestamptz` | NOT NULL DEFAULT `now()` |
| `updated_at` | `timestamptz` | NOT NULL DEFAULT `now()` |

- **Indexes:** `(status, priority, created_at DESC)`, `(assigned_to, status)`, `(patient_id)`.

### 3.12 `support_ticket_messages` *(Supporting Table)*
Tracks internal help desk notes and outbound patient emails linked to a ticket.

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `uuid` | PK, DEFAULT `gen_random_uuid()` |
| `ticket_id` | `uuid` | NOT NULL, FK → `support_tickets(id)` ON DELETE RESTRICT |
| `author_id` | `uuid` | NOT NULL, FK → `profiles(id)` |
| `message_type` | `text` | NOT NULL, `CHECK (message_type IN ('internal_note','outbound_email','patient_reply'))` |
| `subject` | `text` | Nullable |
| `body` | `text` | NOT NULL |
| `notification_id` | `uuid` | Nullable FK → `notifications(id)` |
| `created_at` | `timestamptz` | NOT NULL DEFAULT `now()` |

### 3.13 `notifications`
Transactional outbox & delivery ledger for emails (confirmations, 24h reminders, cancellations, reschedules, onboarding, help desk outreach).

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `uuid` | PK, DEFAULT `gen_random_uuid()` |
| `idempotency_key` | `text` | UNIQUE, NOT NULL (e.g., `appt:<id>:confirmation`, `appt:<id>:reminder_24h`) |
| `channel` | `text` | NOT NULL DEFAULT `'email'`, `CHECK (channel IN ('email'))` |
| `template_key` | `text` | NOT NULL |
| `recipient_email` | `text` | NOT NULL |
| `recipient_profile_id` | `uuid` | Nullable FK → `profiles(id)` |
| `appointment_id` | `uuid` | Nullable FK → `appointments(id)` |
| `support_ticket_id` | `uuid` | Nullable FK → `support_tickets(id)` |
| `payload` | `jsonb` | NOT NULL DEFAULT `'{}'::jsonb` *(minimal template vars — avoid sensitive medical content)* |
| `scheduled_for` | `timestamptz` | NOT NULL DEFAULT `now()` |
| `next_attempt_at` | `timestamptz` | NOT NULL DEFAULT `now()` |
| `status` | `text` | NOT NULL DEFAULT `'pending'`, `CHECK (status IN ('pending','processing','sent','delivered','bounced','failed','cancelled'))` |
| `attempt_count` | `integer` | NOT NULL DEFAULT `0` |
| `max_attempts` | `integer` | NOT NULL DEFAULT `5` *(proposed default)* |
| `provider_message_id` | `text` | Nullable (Resend ID) |
| `last_webhook_event_id` | `text` | Nullable *(deduplicates replayed webhooks)* |
| `last_provider_event_at` | `timestamptz` | Nullable *(prevents out-of-order webhook regression — ADR-14)* |
| `last_error` | `text` | Nullable |
| `lock_token` | `uuid` | Nullable *(fencing token assigned per claim — ADR-14)* |
| `locked_at` | `timestamptz` | Nullable |
| `sent_at` | `timestamptz` | Nullable |
| `created_at` | `timestamptz` | NOT NULL DEFAULT `now()` |
| `updated_at` | `timestamptz` | NOT NULL DEFAULT `now()` |

- **Worker Poll Index:** Partial index on `(next_attempt_at) WHERE status = 'pending'`.
- **Suppression Index:** `(appointment_id, status) WHERE appointment_id IS NOT NULL`.
- **Webhook Lookup Index:** Unique partial index on `provider_message_id WHERE provider_message_id IS NOT NULL`.

### 3.14 `audit_logs`
Append-only security & administrative audit trail.

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `uuid` | PK, DEFAULT `gen_random_uuid()` |
| `actor_id` | `uuid` | Nullable FK → `profiles(id)` (`NULL` for system/cron worker) |
| `actor_role` | `text` | NOT NULL |
| `action` | `text` | NOT NULL (e.g., `doctor.deactivated`, `document.signed_url_issued`, `appointment.cancelled_by_admin`) |
| `entity_type` | `text` | NOT NULL |
| `entity_id` | `uuid` | Nullable |
| `summary` | `text` | NOT NULL *(human-readable, PHI-minimized)* |
| `metadata` | `jsonb` | NOT NULL DEFAULT `'{}'::jsonb` *(diffs of non-sensitive fields only)* |
| `ip_address` | `inet` | Nullable |
| `user_agent` | `text` | Nullable |
| `created_at` | `timestamptz` | NOT NULL DEFAULT `now()` |

- **Immutability:** Revoke `UPDATE`, `DELETE`, `TRUNCATE` from `anon`, `authenticated`, and standard app roles; no RLS `UPDATE`/`DELETE` policies exist; attach a `BEFORE UPDATE OR DELETE` trigger raising an exception as defense-in-depth (`ADR-12`). Same immutability applies to `appointment_events`.
- **Indexes:** `(created_at DESC)`, `(entity_type, entity_id)`, `(actor_id, created_at DESC)`, `(action, created_at DESC)`.

---

## 4. Transaction Boundaries & Global Lock Hierarchy

To prevent deadlocks across concurrent booking, rescheduling, cancellation, and deactivation transactions (`ADR-02`), every mutating RPC **must** acquire locks in this strict global order:

1. **`doctors`** rows (sorted by `id ASC` when locking two doctors).
2. **`appointments`** rows (sorted by `id ASC`).
3. **`notifications`** rows (last).

| Workflow | Atomic Transaction Contents |
| --- | --- |
| **Book Appointment** | Lock target `doctors` row (`FOR UPDATE`) → validate doctor active & accepting bookings → validate patient exists & `auth.users.email_confirmed_at IS NOT NULL` → check scoped `(booked_by, idempotency_key)` + `request_fingerprint` → validate schedule window (in hospital TZ) & no unavailability/holiday → insert `appointments` (`confirmed`, `blocked_range`) → insert `appointment_events` (`confirmed`) → insert confirmation + conditional 24h reminder rows in `notifications` → insert `audit_logs`. |
| **Reschedule Appointment** | Fetch `old.doctor_id` (unlocked read) → lock `old.doctor_id` and `target_doctor_id` in **`id ASC`** order → lock old `appointments` row → re-verify `old.doctor_id` unchanged (retry/fail cleanly if changed) → validate ownership/role & cutoff *(waive cutoff if `requires_reassignment = true`)* → validate **target** doctor is active & accepting bookings *(old doctor MAY be deactivated)* → validate new slot → update old row to `rescheduled` first (frees old slot inside tx) + set `reassignment_resolved_at = now()` if flagged → insert new `confirmed` row linked via `rescheduled_from_id` → link old `rescheduled_to_id` → cancel old pending reminder notifications → insert `appointment_events` on both rows (`rescheduled` / `confirmed`, plus `reassignment_resolved` if applicable) → queue rescheduled email + new 24h reminder → insert `audit_logs`. |
| **Cancel Appointment** | Fetch `old.doctor_id` → lock `doctors` row then `appointments` row → validate ownership/role, cutoff *(waive cutoff if `requires_reassignment = true`)*, and allowed status → update status to `cancelled` + actor/reason/timestamp + `reassignment_resolved_at` if flagged → cancel all `pending` reminder notifications for this appointment → insert `appointment_events` (`cancelled`) → queue cancellation email → insert `audit_logs`. |
| **Deactivate Doctor** | Lock `doctors` row → set `status = 'deactivated'`, `accepts_bookings = false`, `deactivated_at`, `deactivated_by`, `deactivation_reason` → lock & flag all future `confirmed` appointments with `requires_reassignment = true` + append `reassignment_flagged` event → insert `audit_logs` → *(Edge Function bans Auth user if requested and queues Admin/Help Desk impact alert)*. |
| **Add Leave / Holiday** | If doctor-specific, lock `doctors` row; if hospital-wide (`doctor_id IS NULL`), lock overlapping `doctors` rows in `id ASC` order → insert `doctor_unavailability` → flag overlapping future `confirmed` appointments with `requires_reassignment = true` + append `reassignment_flagged` event → insert `audit_logs`. |
| **Approve Doctor Application** | Lock `doctor_applications` row → verify `status IN ('pending','under_review')` → link newly created Auth user/profile → insert `doctors` row → mark application `approved` with `created_doctor_id` → queue welcome/onboarding email → insert `audit_logs`. |
