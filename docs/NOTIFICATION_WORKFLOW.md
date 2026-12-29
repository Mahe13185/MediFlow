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
| `appointment_cancelled` | Successful `cancel_appointment` | `now()` | Patient | Never suppressed |
| `appointment_rescheduled` | Successful `reschedule_appointment` | `now()` | Patient | Never suppressed |
| `doctor_application_received` | `submit-doctor-application` | `now()` | Applicant | — |
| `doctor_application_admin_alert` | `submit-doctor-application` | `now()` | Admin notification inbox | — |
| `doctor_application_approved` | `approve-doctor-application` | `now()` | Doctor | — |
| `doctor_application_rejected` | `reject-doctor-application` | `now()` | Applicant | — |
| `helpdesk_outreach` | `send-helpdesk-email` | `now()` | Patient | Linked to `support_ticket_messages` |
| `doctor_deactivated_impact_alert` | `deactivate_doctor` (when > 0 future appts) | `now()` | Admin / Help Desk inbox | — |

*(Email verification & password reset emails are managed directly by Supabase Auth configured to use Resend SMTP for consistent branding and deliverability.)*

---

## 4. 24-Hour Reminder Edge Cases

| Scenario | Behavior |
| --- | --- |
| Booked 7 days in advance | Confirmation sent immediately; reminder queued with `scheduled_for = slot_start - 24h`. |
| Booked 10 hours in advance | Confirmation sent immediately; **no** 24-hour reminder queued (`AS-06`). |
| Cancelled 3 days before slot | Pending reminder row immediately marked `status = 'cancelled'`; worker also skips if appointment is no longer `confirmed`. |
| Cancelled 24h 01m before slot (race with worker) | Worker re-checks `appointments.status` inside DB query right before calling Resend; aborts send and marks `cancelled`. |
| Rescheduled from Tue → Thu | Old Tue reminder marked `cancelled`; rescheduled email sent immediately; new Thu reminder queued for `Thu slot_start - 24h`. |
| Patient email bounced earlier | Bounce recorded via webhook on `notifications`; surfaced to Help Desk/Admin UI so staff can reach patient by phone. |
| Worker crash mid-batch | Stale `processing` rows older than 5 minutes (`locked_at < now() - interval '5 min'`) are safely reclaimed on the next cron tick. |

---

## 5. Retry Policy & Dead-Letter Visibility

- On transient failure (HTTP `429`, `5xx`, network timeout):
  - Increment `attempt_count`.
  - Apply exponential backoff: `2m → 10m → 30m → 2h → 6h` (`max_attempts = 5`).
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
- Cron trigger uses a Vault-stored secret header verified with constant-time comparison in `dispatch-notifications`.
