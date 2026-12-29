# MediFlow — API & RPC Specification

MediFlow does **not** run a redundant custom Express/REST middle tier. Its backend API surface consists of:

1. **Supabase PostgREST** — Read-heavy, RLS-protected queries on safe views and tables.
2. **PostgreSQL RPC Functions** — Atomic transactional business workflows (especially appointments & doctor lifecycle).
3. **Supabase Edge Functions** — External I/O, secrets, privileged Auth actions, Storage signed URLs, and email processing.

---

## 1. Standard Error Contract

All RPCs and Edge Functions return structured, predictable errors without leaking stack traces or internal SQL details:

```json
{
  "error": {
    "code": "SLOT_UNAVAILABLE",
    "message": "The selected time slot is no longer available.",
    "details": {
      "suggested_slots": [
        { "slot_start": "2026-12-30T05:00:00Z", "slot_end": "2026-12-30T05:20:00Z" },
        { "slot_start": "2026-12-30T05:40:00Z", "slot_end": "2026-12-30T06:00:00Z" }
      ]
    }
  }
}
```

### Canonical Error Codes

| Code | HTTP / Meaning |
| --- | --- |
| `UNAUTHENTICATED` | `401` — Missing or invalid JWT |
| `EMAIL_NOT_VERIFIED` | `403` — Patient email verification required |
| `FORBIDDEN` | `403` — Role or ownership check failed |
| `NOT_FOUND` | `404` — Entity does not exist or caller lacks visibility |
| `VALIDATION_ERROR` | `400` — Schema/business rule validation failed |
| `DOCTOR_UNAVAILABLE` | `409` — Doctor deactivated or not accepting bookings |
| `SLOT_UNAVAILABLE` | `409` — Slot booked concurrently, outside schedule, or blocked by leave/holiday |
| `CUTOFF_PASSED` | `409` — Cancellation/reschedule window expired |
| `INVALID_STATE_TRANSITION` | `409` — Action invalid for current status |
| `IDEMPOTENCY_CONFLICT` | `409` — Same `idempotency_key` reused with different request parameters |
| `DUPLICATE_APPLICATION` | `409` — Pending onboarding application already exists for email |
| `FILE_INVALID` | `400` — Unsupported MIME, magic-byte mismatch, or exceeds 10 MB |
| `RATE_LIMITED` | `429` — Too many requests |
| `INTERNAL_ERROR` | `500` — Unexpected server error (correlation ID logged) |

---

## 2. PostgreSQL RPC Functions (Atomic Workflows)

### 2.1 Availability & Scheduling

| Function | Allowed Roles | Purpose |
| --- | --- | --- |
| `get_available_slots(p_doctor_id uuid, p_from_date date, p_to_date date, p_duration_minutes int)` | `anon`, `patient`, `doctor`, `receptionist`, `admin` | Expands `doctor_schedules` within **central hospital operating hours** (Decision 5) in hospital TZ (`Asia/Kolkata` — `AS-01`), validates `p_duration_minutes` ∈ doctor's `offered_durations_minutes` (`15 / 30 / 60` — Decision 6), caps range at max `max_booking_horizon` (default 30 days, Admin-configurable — Decision 7; hard 90-day DoS cap), subtracts active `doctor_unavailability`, hospital holidays, past/lead-time slots, and active `appointments` (`blocked_range`). **No patient PII returned.** |
| `get_alternative_slots(p_doctor_id uuid, p_target_start timestamptz, p_limit int default 5, p_include_same_dept boolean default true)` | `patient`, `receptionist`, `admin` | Returns nearest available slots with the same doctor, and optionally active doctors in the same department. |

### 2.2 Appointment Lifecycle

| Function | Allowed Roles | Purpose |
| --- | --- | --- |
| `book_appointment(p_doctor_id uuid, p_slot_start timestamptz, p_duration_minutes int, p_patient_id uuid default null, p_reason_for_visit text default null, p_idempotency_key text default null)` | `patient` (`can_book`, verified), `receptionist`, `admin` | Atomically reserves slot, validates `p_duration_minutes` ∈ doctor's offered durations & hospital operating hours, sets status `confirmed`, writes `appointment_events`, queues confirmation + conditional 24h reminder in `notifications` *(only when patient has email — Decision 4)*, logs audit event. |
| `reschedule_appointment(p_appointment_id uuid, p_new_slot_start timestamptz, p_duration_minutes int default null, p_new_doctor_id uuid default null, p_reason text default null, p_idempotency_key text default null)` | `patient` (≥ 6h cutoff, max 2 patient reschedules; waived if flagged), `receptionist`, `admin` | Atomically preserves history (`ADR-05` / Conflict `C-01`), creates linked `confirmed` row, increments `patient_reschedule_count` for patient-initiated changes only (Decision 8), cancels old pending reminder, logs events, queues email if email exists. |
| `cancel_appointment(p_appointment_id uuid, p_reason text default null)` | `patient` (≥ 6h cutoff; waived if flagged), `receptionist`, `admin` | Atomically marks appointment `cancelled`, cancels pending reminder notifications, records `appointment_events` & `audit_logs`, queues cancellation email if email exists. |
| `transition_appointment_status(p_appointment_id uuid, p_new_status text, p_reason text default null)` | `doctor` (own), `receptionist`, `admin` | Enforces exact canonical transition table in [APPOINTMENT_WORKFLOW.md](file:///Users/mahendra/AI/MediFlow/docs/APPOINTMENT_WORKFLOW.md#L9-L60) (e.g., `confirmed → checked_in/no_show/completed`, `checked_in → in_consultation/completed/no_show`, `in_consultation → completed`). *(Optional pending Q10.)* |

### 2.3 Doctor & Patient Workflows

| Function | Allowed Roles | Purpose |
| --- | --- | --- |
| `complete_patient_profile(p_payload jsonb)` | `patient` (own) | Updates allowed intake/profile fields, records DPDP `consent_version`/`consented_at`, ensures `patient_code` exists. |
| `deactivate_doctor(p_doctor_id uuid, p_reason text)` | `admin` | Sets doctor `deactivated` (`accepts_bookings = false`), flags future `confirmed` appointments with `requires_reassignment = true`, appends events & audit log. Returns count of impacted appointments. |
| `search_patients(p_query text, p_limit int default 20)` | `receptionist`, `admin` | Minimum-necessary patient lookup by `patient_code`, name, email, or phone. |

---

## 3. Supabase Edge Functions

All endpoints validate requests with Zod and verify JWTs (except intentionally public rate-limited routes or webhook-signature-verified routes).

### 3.1 Doctor Onboarding & Staff Provisioning

| Function Path | Auth / Role | Purpose |
| --- | --- | --- |
| `POST /submit-doctor-application` | Public (rate-limited) | Validates onboarding fields, prevents duplicate pending email, inserts `doctor_applications`, queues admin alert + applicant receipt email, writes audit log. |
| `POST /approve-doctor-application` | `admin` | Creates/invites Auth user (server Admin API), creates `profiles` (`doctor`), creates `doctors` row, updates application to `approved`, queues onboarding email, writes audit log. |
| `POST /reject-doctor-application` | `admin` | Marks application `rejected` with reason, queues polite notification email, writes audit log. |
| `POST /create-doctor` | `admin` | Directly provisions an Auth user/invite, `profiles`, and `doctors` row in one workflow; writes audit log. |
| `POST /invite-staff` | `admin` | Creates/invites `receptionist` or `admin` account with assigned role; writes audit log. |
| `POST /set-user-active` | `admin` | Syncs `profiles.is_active` and Supabase Auth ban/unban status; writes audit log. |

### 3.2 Document Management

| Function Path | Auth / Role | Purpose |
| --- | --- | --- |
| `POST /request-document-upload` | `patient` (own medical history, verified), `doctor` (consultation-related, assigned), `admin` *(Help Desk upload scope pending)* | Validates configurable MIME/size defaults (`application/pdf`, `image/jpeg`, `image/png`; `10 MB` max; no fixed count limit); creates `documents` row (`pending`); returns short-lived signed upload URL + `document_id`. |
| `POST /finalize-document-upload` | Uploader or `admin` | Verifies object exists in Storage, checks real byte size + file magic bytes, computes SHA-256, marks `verified`, logs audit event. |
| `POST /get-document-download-url` | Authorized viewer | Verifies RBAC + doctor-patient relationship + `verified` status; logs `document.signed_url_issued`; returns 60–120 s (max 300 s) signed URL. |

### 3.3 Help Desk & Notifications

| Function Path | Auth / Role | Purpose |
| --- | --- | --- |
| `POST /send-helpdesk-email` | `receptionist`, `admin` | Sanitizes & sends templated email directly linked to `patient_id` / optional `appointment_id` in MVP (`support_tickets` deferred — Decision 13 / `C-06`), verifies patient has an email address (Decision 4), enqueues into `notifications`, logs audit event. |
| `POST /dispatch-notifications` | Cron Vault secret only (`internal`) | Claims due `notifications` rows with `FOR UPDATE SKIP LOCKED`, checks live appointment cancellation suppression, calls Resend API with idempotency key, updates status or schedules exponential retry. |
| `POST /webhooks/resend` | Resend webhook HMAC signature | Verifies webhook signature, updates `notifications.status` (`delivered`, `bounced`, `failed`) idempotently. |

---

## 4. Safe Read Views (PostgREST)

- `public_departments_view` — active departments (`id`, `name`, `slug`, `description`).
- `public_doctors_view` — active doctors accepting bookings (excludes private email, phone, and internal deactivation metadata).
- `helpdesk_patient_summary_view` — **`WITH (security_invoker = true)`**; minimum-necessary patient identity & contact fields for lookup (excludes sensitive document links/contents).

---

## 5. Idempotency & Pagination Rules

- **Mutation Idempotency (`ADR-13`):** `book_appointment` and `reschedule_appointment` accept an optional `p_idempotency_key` (UUID generated per attempt by client), uniquely scoped per **`(booked_by, idempotency_key)`** with a `request_fingerprint` check. Matching retries return the original committed appointment; mismatched parameters return `IDEMPOTENCY_CONFLICT` so keys can never leak another user's appointment.
- **Pagination:** List queries use deterministic cursor or keyset pagination (`limit` max 100) sorted by indexed columns (`slot_start`, `created_at`).
- **Rate Limits:** Public submission (`submit-doctor-application`) and Help Desk email endpoints enforce per-IP / per-user quotas to prevent abuse.


---

## 6. Phase 6 Milestone 1 — Doctor Onboarding API & Edge Function

### PostgreSQL RPCs
- `POST /rest/v1/rpc/submit_doctor_application` — public (`anon`, `authenticated`); returns `{ id, status: "pending", submitted_at }`.
- `POST /rest/v1/rpc/list_doctor_applications` — active `admin` only; optional `p_status` filter (`pending`, `approved`, `rejected`).
- `POST /rest/v1/rpc/review_doctor_application` — active `admin` only; `p_decision IN ('approved', 'rejected')`, `p_review_notes` required (≥ 5 chars) on rejection.
- `service_role`-only RPCs: `begin_doctor_provisioning`, `complete_doctor_provisioning`, `fail_doctor_provisioning`, `find_auth_user_id_by_email`.

### Edge Function
- `POST /functions/v1/provision-doctor` (`verify_jwt = true`, active `admin` required)
  - Body: `{ "application_id": "<uuid>" }`
  - Success (`200`): `{ "doctor_id": "<uuid>", "doctor_code": "DR-...", "provisioning_status": "provisioned", "idempotent_replay": boolean }`
  - In-progress conflict (`409`), invalid request (`400`), unauthorized (`401`/`403`), recoverable failure (`500` with `provisioning_status: "failed"`).

---

## 7. Phase 8 — Notification Infrastructure RPCs & Edge Functions

### PostgreSQL RPCs
- `service_role`-only (`SECURITY DEFINER`, `SET search_path = ''`):
  - `claim_pending_notifications(p_batch_size, p_lease_seconds)`
  - `recheck_notification_before_send(p_id, p_lock_token)`
  - `mark_notification_sent(p_id, p_lock_token, p_provider_message_id)`
  - `mark_notification_failed(p_id, p_lock_token, p_error, p_is_permanent, p_backoff_seconds)`
  - `apply_notification_webhook_event(p_event_id, p_provider_message_id, p_event_type, p_event_at, p_error)`
- Active `admin`-only:
  - `get_notification_summary_admin()`
  - `list_notifications_for_admin(p_status, p_limit)`
  - `retry_notification_admin(p_notification_id)`

### Edge Functions
- `POST /functions/v1/dispatch-notifications` (`verify_jwt = false`; requires constant-time `X-Cron-Secret` OR active Admin JWT). Returns `{ claimed, sent, retried, permanently_failed, suppressed, stale_fenced }`.
- `POST /functions/v1/resend-webhook` (`verify_jwt = false`; requires valid raw-body Svix HMAC headers `svix-id`, `svix-timestamp`, `svix-signature` within `±300s`). Returns `{ applied, outcome, notification_id?, status? }`.

---

## 8. Phase 10 — Admin & Help Desk Operational RPCs

- Active `admin` only (`SECURITY DEFINER`, `SET search_path = ''`):
  - `get_admin_dashboard_stats()`
  - `list_audit_logs_admin(p_action, p_actor_role, p_entity_type, p_limit, p_offset)` (read-only)
  - `get_hospital_settings_admin()`
  - `update_hospital_settings_admin(...)` (validated & audited)
- Active staff (`receptionist` / `admin`):
  - `get_helpdesk_dashboard_stats()`
  - `search_patients_for_staff(p_query, p_limit)` (minimum-necessary fields + wildcard-escaped + audited)
  - `get_patient_appointments_for_staff(p_patient_id)`
  - `register_walkin_patient(...)` (optional email, mandatory mobile, advisory-locked duplicate guard, DB-generated `MF-YYYY-000001`, audited)

---

## 9. Phase 11 — Secure Document Management RPCs & Edge Functions

### PostgreSQL RPCs
- Patient: `list_my_documents()`, `hide_my_document(p_document_id)` (soft-hide, audited)
- Doctor: `list_doctor_accessible_patients()`, `list_doctor_documents(p_patient_id)` (strictly enforces `doctor_post_consult_access_days`)
- Staff: `list_documents_for_staff(p_patient_id, p_limit)` (Help Desk: visible patient-uploaded docs; Admin: metadata-only oversight)
- `service_role`-only: `authorize_document_upload`, `finalize_document_upload`, `authorize_document_download`

### Edge Functions (`verify_jwt = true`)
- `POST /functions/v1/document-upload` (`multipart/form-data`: `file`, `patient_id`, optional `appointment_id`, `category`, `title`, optional `idempotency_key`)
- `POST /functions/v1/get-document-download-url` (`{ document_id, mode?: 'download' | 'preview' }`) — returns 60s signed URL after RBAC + audit log.
