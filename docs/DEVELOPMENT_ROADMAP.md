# MediFlow — Development Roadmap

A dependency-ordered, 12-phase commercial delivery plan. Each phase has clear deliverables and **exit criteria** — no phase is marked complete until its workflows and security checks are verified.

---

## Dependency Adjustments from Initial Outline

Two small technical dependency refinements improve delivery safety and avoid rework:

1. **Notifications Engine (Phase 8) follows Booking Engine (Phase 7)** cleanly because the booking RPC writes to the `notifications` outbox; the table is created in Phase 3 migrations, while the Resend worker + cron + webhooks are wired and verified in Phase 8.
2. **Core Layout & Shared Shell** is built in Phase 2, **Patient/Doctor Portals** in Phase 9, **Admin/Help Desk Portals** in Phase 10, and **Document Management** in Phase 11 — note that **Admin Doctor Onboarding UI** needs minimal functional controls tested during Phase 6 (via integration tests / minimal admin view) or completed visually in Phase 10.
3. **Security & RLS Testing** is **continuous** starting in Phase 3 (not left purely to Phase 12); Phase 12 executes full end-to-end QA, penetration/RLS audit, backups/restore drill, and production go-live.

---

> **Scope Alignment Note:** Initial-release vs. deferred boundaries below reflect the 17 user-preferred proposals in [CLIENT_DECISION_REGISTER.md](file:///Users/mahendra/AI/MediFlow/docs/CLIENT_DECISION_REGISTER.md) (**`User-preferred proposal — pending hospital/client sign-off`**). No hospital/client sign-off has been obtained yet.

### Initial-Release (MVP) vs. Deferred Scope

- **Included in Initial Release (Proposed):** Single physical hospital (English only), patient registration (with email online / mobile-only via Help Desk), DB-generated `MF-YYYY-000001` IDs, family/dependent accounts with isolated records, doctor onboarding (optional photo/proofs) + independent post-approval schedule editing within hospital hours, 15/30/60 min appointment durations, 30-day default max advance booking, 6-hour patient cancel/reschedule cutoff (max 2 patient reschedules), doctor deactivation reassignment flow, 6 operational statuses, transactional emails, Help Desk patient lookup + appointment assistance + audited medical document view/download.
- **Deferred to Future Release (NOT in MVP):**
  - Support tickets & ticket message threads (Decision 13).
  - Mandatory Help Desk document access-reason prompts (`C-02` / Decision 12 — *basic audit logging IS retained in MVP*).
  - Multi-language / internationalization (i18n) expansion (Decision 17).
  - Online payments & refunds (Decision 9 / Non-goals).
  - SMS / WhatsApp notifications (Decision 14 / Open Q14).
  - Non-essential marketing/promotional email campaigns (separate opt-in preference — Decision 14).
- **Undecided / Open Policy Governance:**
  - ABHA / ABDM integration & identifier collection (Decision 16 — undecided, not implemented).
  - Data retention durations, privacy notice text, DPDP Grievance Officer / DPO (Decision 15 — pending legal review).
  - Minor-to-adult dependent legal age-transition & consent rules (`C-03` — pending hospital/legal review).
  - Hospital credential verification SOP (Decision 11), formal approval of 10-minute default buffer (`C-04`), and legal sign-off on Help Desk document access (`C-02`).

---

## Phase Breakdown

### Phase 1: Requirements & Architecture *(Complete — Pending Client Sign-Off)*
- **Scope:** Inspect repo, establish foundation docs, schema design, RBAC matrix, booking concurrency model, notification outbox, security model, roadmap, and round-1 [CLIENT_DECISION_REGISTER.md](file:///Users/mahendra/AI/MediFlow/docs/CLIENT_DECISION_REGISTER.md).
- **Exit Criteria:** Formal hospital/client sign-off on `CLIENT_DECISION_REGISTER.md`, conflicts `C-01`–`C-06`, and legal/retention/credential-verification inputs before finalizing Phase 3 migrations.

### Phase 2: Project Initialization & Design System *(Complete — English Only MVP)*
- **Scope:** Scaffold Vite + React + TypeScript (`strict`), Tailwind CSS, `shadcn/ui`, ESLint/Prettier, Vitest, routing skeleton, MediFlow color/typography/spacing tokens, accessible base components, public landing shell. *(English only in initial release per Decision 17; i18n deferred.)*
- **Exit Criteria:** Clean build, typecheck, lint, format check, unit tests, zero production dependency advisories.

### Phase 3: Supabase Configuration & Database Migrations *(In Progress — Milestone 1 Scaffolded)*
- **Scope:** Configure local Supabase CLI project (`supabase/config.toml`), create forward-only versioned SQL migrations for initial-release MVP tables (`hospital_settings`, `profiles`, `patients`, `patient_account_access`, `departments`, `doctor_applications`, `doctors`, `doctor_profile_change_requests`, `doctor_schedules`, `doctor_unavailability`, `appointments`, `appointment_events`, `resolution_tasks`, `documents`, `notifications`, `audit_logs`), `btree_gist` exclusion constraints (doctor w/ 10m buffer + patient w/ actual slot), trigger-maintained `blocked_range`, yearly `MF-YYYY-000001` counter, `private` hardened helpers, RLS + column grants + triggers, safe views (`public_doctors_view` hiding `license_number`, `helpdesk_patient_summary_view` w/ `security_invoker = true`), core transactional RPCs, synthetic seed data, and SQL smoke/negative tests. **Excludes `support_tickets`, `support_ticket_messages`, `ABHA`, `Aadhaar`, and `PAN`.**
- **Local Verification Note:** Execution of `supabase db reset` requires installing the Supabase CLI and starting Docker Desktop locally (or linking a `mediflow-dev` project).

### Phase 4: Authentication & Authorization
- **Scope:** Supabase Auth email/password flows, email verification gate, password reset, MFA readiness for staff roles, `profiles` sync trigger, RLS policies on all tables, role-aware client route guards, automated RLS policy test suite across all 4 roles + `anon`.
- **Exit Criteria:** Verified that no role can read/write unauthorized records directly via PostgREST; `user_metadata` role spoofing fails; deactivated `profiles.is_active = false` blocks access immediately.

### Phase 5: Patient Registration & Profiles
- **Scope:** Patient signup with DPDP notice/consent capture, email verification UX, onboarding intake form (using client-approved identity fields), unique `patient_code` generation, profile editing, appointment history shell.
- **Exit Criteria:** New patient completes signup → verifies email → receives unique `patient_code` → updates profile safely without altering restricted columns.

### Phase 6: Doctor Management & Onboarding
- **Scope:** Departments management, public doctor directory (`public_doctors_view`), public rate-limited `submit-doctor-application` Edge Function, `approve-doctor-application` / `reject-doctor-application` / `create-doctor` Edge Functions, doctor schedules & leave/holiday management, `deactivate_doctor` RPC with impact flagging.
- **Exit Criteria:** Approved doctors can log in and manage schedules/unavailability; deactivated doctors immediately stop accepting bookings while future appointments are flagged for reassignment.

### Phase 7: Appointment Booking Engine
- **Scope:** `get_available_slots`, `get_alternative_slots`, `book_appointment`, `reschedule_appointment`, `cancel_appointment`, and (if enabled) `transition_appointment_status` RPCs; idempotency keys; booking UI with keyboard-accessible slot picker and alternative time suggestions.
- **Exit Criteria:** Automated **concurrency stress test** (e.g., 20 simultaneous requests for one slot) confirms **exactly 1 booking succeeds** and 19 receive structured `SLOT_UNAVAILABLE` + alternatives; cancel/reschedule preserve full immutable history and free slots cleanly.

### Phase 8: Email Confirmations & Reminders
- **Scope:** Resend integration, verified sending domain, HTML-escaped branded templates, `dispatch-notifications` Edge Function worker, `pg_cron` + `pg_net` schedule via Vault secret, `webhooks/resend` HMAC handler, retry/backoff + dead-letter status tracking.
- **Exit Criteria:** Simulated Resend outage leaves booking `confirmed` and succeeds on retry; cancelled/rescheduled appointments never send old reminders; `< 24h` bookings skip redundant reminders; webhook updates delivery status.

### Phase 9: Patient & Doctor Portals
- **Scope:** Complete Patient dashboard (upcoming/past appointments, quick book, reschedule/cancel flows, profile) and Doctor dashboard (daily/weekly schedule, leave manager, patient appointment list scoped to own patients, consult status transitions if Q10 enabled).
- **Exit Criteria:** End-to-end UX verified across mobile/tablet/desktop with real backend integration, proper empty/loading/error states, and zero fake data.

### Phase 10: Admin & Help Desk Portals
- **Scope:** Complete Help Desk portal (patient lookup, walk-in no-email registration, appointment lists, assisted booking/rescheduling/cancellation incl. within 6-hour cutoff, outbound appointment/support email linked to patient/appointment, authenticated medical document viewing/downloading with audit logging for `staff_id`, `patient_id`, `document_id`, `action`, `timestamp` — **mandatory access-reason prompt deferred (`C-02`) and support tickets deferred (Decision 13)**) and Admin portal (doctor onboarding review, doctor/patient/appointment/staff management, `hospital_settings` editor for central hours, 10-min default buffer & 30-day max horizon, reassignment queue for deactivated doctors, failed notification monitor, read-only audit log viewer).
- **Exit Criteria:** Help Desk can resolve patient requests end-to-end with audit entries; Admin can review audit logs, handle deactivated doctor reassignments, and retry failed emails.

### Phase 11: Document Management
- **Scope:** Private `patient-documents` Storage bucket, `request-document-upload` / `finalize-document-upload` / `get-document-download-url` Edge Functions, MIME + magic-byte + 10 MB checks, SHA-256 integrity, PDF/image uploader and viewer UI scoped by RBAC.
- **Exit Criteria:** Cross-patient and unauthorized staff download attempts fail; direct `/storage/v1/object/authenticated/...` requests are blocked by default-deny `storage.objects` RLS; public URLs do not exist; every signed URL issuance writes an audit log entry; invalid file types/disguised executables are rejected and cleaned up.

### Phase 12: Testing, Security Review & Deployment
- **Scope:** Full E2E Playwright suite, RLS/IDOR penetration review, static bundle check (zero service-role keys), accessibility audit (WCAG 2.1 AA), performance check on slot queries, security headers/CSP verification, production Supabase setup (`ap-south-1`, PITR, Storage backup plan), Resend production DNS verification, go-live runbook & client handover.
- **Exit Criteria:** Zero critical/high security findings; backup restore drill completed on staging; client UAT sign-off; production monitoring active.

---

## Ongoing Engineering Gates (Every Phase)

- `tsc --noEmit` passes with strict mode.
- Linter and unit/integration tests pass.
- No hardcoded mock data left behind in production views.
- Schema changes committed as forward-only SQL migrations.
- Documentation updated when business rules or ADRs evolve.
