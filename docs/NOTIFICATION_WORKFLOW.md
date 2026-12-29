# MediFlow — Notification Workflow

## 1. Reliability Principles

1. **Never block or fail a booking on email delivery.** Booking commits synchronously in PostgreSQL; email delivery runs asynchronously via the **transactional outbox** (`notifications` table).
2. **At-least-once queueing, idempotent sending.** Every notification has a unique `idempotency_key` in PostgreSQL and passes the same key to Resend's `Idempotency-Key` header.
3. **Zero reminders for cancelled/rescheduled appointments.** Dual defense: (a) cancel pending reminder rows inside the cancel/reschedule DB transaction, **and** (b) re-verify the live appointment status immediately before the worker sends any reminder.
4. **PHI minimization in emails.** Emails include only scheduling essentials (patient first name/greeting, appointment code, doctor name, department, date/time in IST, hospital address/instructions, portal link). Never include diagnoses, lab reports, documents, or sensitive identity numbers.

---

## 2. Outbox & Delivery Pipeline

```mermaid
flowchart LR
    TX["DB Transaction (book / cancel / reschedule / approve / helpdesk)"] -->|"INSERT pending"| OB["notifications table"]
    CRON["pg_cron (every 1–5 min)"] -->|"POST with Vault secret"| WORKER["Edge Function: dispatch-notifications"]
    WORKER -->|"SELECT ... FOR UPDATE SKIP LOCKED"| OB
    WORKER -->|"Pre-send status check (reminders)"| APPT["appointments table"]
    WORKER -->|"Send email + Idempotency-Key"| RESEND["Resend API"]
    RESEND -->|"Webhook (delivered / bounced)"| WH["Edge Function: webhooks/resend"]
    WH --> OB
```

---

## 3. Notification Templates & Triggers

| `template_key` | Trigger Event | Scheduled For | Recipient | Suppression Rule |
| --- | --- | --- | --- | --- |
| `appointment_confirmed` | Successful `book_appointment` | `now()` | Patient | Never suppressed after commit |
| `appointment_reminder_24h` | Successful `book_appointment` or `reschedule_appointment` | `slot_start - 24 hours` *(only if `slot_start - now() > 24h`)* | Patient | Suppressed if appointment status ≠ `confirmed` at send time *(also cancelled in DB on cancel/reschedule)* |
| `appointment_cancelled` | Successful `cancel_appointment` | `now()` | **Both parties** (patient + doctor, when email exists) | Never suppressed |
| `appointment_rescheduled` | Successful `reschedule_appointment` | `now()` | **Both parties** (patient + doctor, when email exists) | Never suppressed |
| `doctor_leave_patient_notice` | Doctor leave/unavailability impacting `confirmed` appts | `now()` | Affected patient(s) *(if email exists)* | Creates Admin `resolution_tasks` |
| `replacement_appointment_proposed` | Admin confirms proposed replacement doctor/slot | `now()` | Patient *(if email exists)* | Requires explicit patient acceptance |
| `doctor_application_received` | `submit-doctor-application` | `now()` | Applicant | — |
| `doctor_application_admin_alert` | `submit-doctor-application` | `now()` | Admin notification inbox | — |
| `doctor_application_approved` | `approve-doctor-application` | `now()` | Doctor | — |
| `doctor_application_rejected` | `reject-doctor-application` | `now()` | Applicant | — |
| `helpdesk_outreach` | `send-helpdesk-email` | `now()` | Patient *(if email present)* | Linked to `patient_id` / optional `appointment_id` in MVP (`support_tickets` deferred — Decision 13 / `C-06`) |
| `doctor_deactivated_impact_alert` | `deactivate_doctor` (when > 0 future appts) | `now()` | Admin / Help Desk inbox | — |

*(Email verification & password reset emails are managed directly by Supabase Auth configured to use Resend SMTP — recommended provider `ADR-11` — for consistent branding and deliverability; note that Auth SMTP delivery logs are monitored separately from the `notifications` outbox table.)*

---

## 4. 24-Hour Reminder Edge Cases

| Scenario | Behavior |
| --- | --- |
| Booked 7 days in advance | Confirmation sent immediately; reminder queued with `scheduled_for = slot_start - 24h`. |
| Booked 10 hours in advance | Confirmation sent immediately; **no** 24-hour reminder queued (`AS-06`). |
| Cancelled 3 days before slot | Pending reminder row immediately marked `status = 'cancelled'`; worker also skips if appointment is no longer `confirmed`. |
| Cancelled 24h 01m before slot (race with worker) | Worker re-checks `appointments.status` inside DB query right before calling Resend; aborts send and marks `cancelled`. |
| Rescheduled from Tue → Thu | Old Tue reminder marked `cancelled`; rescheduled email sent immediately; new Thu reminder queued for `Thu slot_start - 24h`. |
| Patient has **no email** (Help Desk walk-in, Decision 4) | Do **not** enqueue rows into `notifications` when `patients.email IS NULL`. Appointment still confirms atomically; Help Desk relies on mobile number/in-person confirmation. |
| Non-essential marketing / promotional messages (Decision 14) | Excluded from transactional outbox. If introduced later, maintain separate opt-in preferences so transactional reminders remain unaffected. |
| Patient email bounced earlier | Bounce recorded via webhook on `notifications`; surfaced to Help Desk/Admin UI so staff can reach patient by phone. |
| Worker crash mid-batch | Each claim assigns a **`lock_token uuid`** (fencing token — `ADR-14`). Stale `processing` rows older than 5 minutes (`locked_at < now() - interval '5 min'`) are safely reclaimed with a new `lock_token`; late writes from the old worker fail the `WHERE id = $1 AND lock_token = $2` guard cleanly. Keep batch size small (10–25 rows) with short HTTP timeouts (10 s). |
| Patient updated email before `T-24h` | For `appointment_reminder_24h`, worker reads the current verified email from `auth.users`/`profiles` at send time (recording the sent address back into `recipient_email` as the audit snapshot). |
| Out-of-order / replayed Resend webhook | Webhook verifies HMAC signature, deduplicates via `last_webhook_event_id`, and updates status **monotonically** (`ADR-14`): `delivered`/`bounced` are never overwritten by a delayed worker write of `sent` (worker only updates `WHERE status = 'processing'`). |
| Resend `Idempotency-Key` window expiry | Provider idempotency keys expire after a bounded window (e.g., 24 h). Worker records `provider_message_id` immediately on 2xx response and only retries ambiguous network timeouts inside the safe window; older ambiguous rows are flagged for Admin review rather than blindly re-sent. |

---

## 5. Retry Policy & Dead-Letter Visibility *(Proposed Engineering Defaults)*

- On transient failure (HTTP `429`, `5xx`, network timeout):
  - Increment `attempt_count`.
  - Apply exponential backoff: `2m → 10m → 30m → 2h → 6h` (`max_attempts = 5` — *proposed default `AS-14`*).
  - Keep `status = 'pending'`, record sanitized `last_error`.
- On permanent failure (invalid address `4xx`, or `attempt_count >= max_attempts`):
  - Mark `status = 'failed'`.
  - Surface in the **Admin Portal → Notification Health** panel for manual inspection and retry.
- **Note on stale reminders:** A reminder email is never sent *after* `slot_start` has already passed; expired retries are marked `cancelled` with reason `'appointment_time_passed'`.

---

## 6. Deliverability & Security Checklist (Pre-Launch)

- Dedicated verified hospital sending domain in Resend (e.g., `notifications@hospital-domain.in`).
- DNS records configured and verified: **SPF**, **DKIM**, and **DMARC**.
- Resend webhook endpoint protected by HMAC signature verification.
- Separate Resend API key & test recipients in Staging so synthetic tests never email real patients.
- Cron trigger uses a Vault-stored secret header (`X-Cron-Secret`) verified with SHA-256 + constant-time comparison (`timingSafeEqual`) in `dispatch-notifications`; fails closed if secret is missing. Only `dispatch-notifications` and `webhooks/resend` deploy with `--no-verify-jwt` (`webhooks/resend` verifies raw-body Svix HMAC headers `svix-id`, `svix-timestamp`, `svix-signature` with a 5-minute replay window before JSON parsing); all other Edge Functions enforce JWT verification.
- **MVP Channel & Language:** **Email only**, **English only** (SMS/WhatsApp and additional languages deferred to future releases). All notifications carry status **`User-preferred proposal — pending hospital/client sign-off`**.

---

## 7. Phase 8 Implementation Status (Local Supabase)

- **Implemented (`20261229000015_notification_infrastructure.sql` + Edge Functions):**
  - Extended `public.notifications` statuses (`retry_scheduled`, `delayed`, `complained`, `permanently_failed`), lease expiry (`lease_expires_at`), and failure classification (`transient` / `permanent`).
  - Added `public.notification_webhook_events` deduplication ledger (`FORCE RLS`, `service_role` write, active Admin read-only).
  - Hardened `service_role`-only RPCs (`SET search_path = ''`): `claim_pending_notifications`, `recheck_notification_before_send`, `mark_notification_sent`, `mark_notification_failed`, `apply_notification_webhook_event`.
  - Active-Admin-only RPCs: `get_notification_summary_admin`, `list_notifications_for_admin`, `retry_notification_admin` (audited in `public.audit_logs`).
  - Enhanced `book_appointment` (adds `doctor_appointment_booked`), `cancel_appointment` / `reschedule_appointment` (suppresses both `pending` and `retry_scheduled` reminders), and `create_doctor_leave` (adds `admin_leave_resolution_task` when confirmed appointments are impacted).
  - Shared branded HTML-escaped templates (`supabase/functions/_shared/email-templates.ts`) and constant-time Svix HMAC-SHA256 verifier (`supabase/functions/_shared/svix.ts`).
  - Edge Functions `dispatch-notifications` and `resend-webhook` configured with `verify_jwt = false` in `supabase/config.toml` and strict secret/HMAC auth inside code.
  - Idempotent `pg_cron` (`* * * * *`) + `pg_net` hook (`private.trigger_notification_dispatch`) that safely no-ops until Vault secrets `mediflow_dispatch_url` and `mediflow_cron_dispatch_secret` are provisioned.
- **Verified locally (zero real emails sent):** SQL unit/auth tests (`phase8_notifications_test.sql`), independent-session concurrency tests (`phase8_dispatch_concurrency_test.sh`), live HTTP Edge Function tests with local loopback mock Resend server (`phase8_edge_http_test.sh`), and Vitest template/Svix tests (`src/features/notifications/notifications.test.ts`).
- **Pre-production / deferred items:** Dedicated Resend sending domain (SPF/DKIM/DMARC), staging/production Vault secret provisioning (`RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `CRON_DISPATCH_SECRET`), and the Admin UI Notification Health screen (Phase 10).
