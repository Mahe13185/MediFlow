# MediFlow — Development Roadmap

A dependency-ordered, 12-phase commercial delivery plan. Each phase has clear deliverables and **exit criteria** — no phase is marked complete until its workflows and security checks are verified.

---

## Dependency Adjustments from Initial Outline

Two small technical dependency refinements improve delivery safety and avoid rework:

1. **Notifications Engine (Phase 8) follows Booking Engine (Phase 7)** cleanly because the booking RPC writes to the `notifications` outbox; the table is created in Phase 3 migrations, while the Resend worker + cron + webhooks are wired and verified in Phase 8.
2. **Core Layout & Shared Shell** is built in Phase 2, **Patient/Doctor Portals** in Phase 9, **Admin/Help Desk Portals** in Phase 10, and **Document Management** in Phase 11 — note that **Admin Doctor Onboarding UI** needs minimal functional controls tested during Phase 6 (via integration tests / minimal admin view) or completed visually in Phase 10.
3. **Security & RLS Testing** is **continuous** starting in Phase 3 (not left purely to Phase 12); Phase 12 executes full end-to-end QA, penetration/RLS audit, backups/restore drill, and production go-live.

---

## Phase Breakdown

### Phase 1: Requirements & Architecture *(Current Phase — Complete)*
- **Scope:** Inspect repo, establish foundation docs, schema design, RBAC matrix, booking concurrency model, notification outbox, security model, roadmap, open client questions.
- **Exit Criteria:** Client/stakeholder sign-off on core architecture, ADRs, and blocking Phase 3/5 questions (patient identity fields, `patient_code` format, buffer/cutoff policy, deactivation behavior, Q10, Q12, Q18–Q20).

### Phase 2: Project Initialization & Design System
- **Scope:** Scaffold Vite + React + TypeScript (`strict`), Tailwind CSS, `shadcn/ui`, ESLint/Prettier, Vitest/Playwright setup, routing skeleton, MediFlow color/typography/spacing tokens, accessible base components, public landing shell.
- **Exit Criteria:** Clean build, typecheck, lint, verified WCAG AA contrast on token pairs, responsive base layout verified on desktop/tablet/mobile.

### Phase 3: Supabase Configuration & Database Migrations
- **Scope:** Configure local Supabase CLI project, create versioned SQL migrations for all 14 tables, `btree_gist` exclusion constraints, indexes, sequences, `private` helper functions, safe public views, seed script (synthetic data only), and TypeScript DB type generation.
- **Exit Criteria:** Fresh `supabase db reset` succeeds cleanly; constraints verified with negative SQL tests (overlapping booking rejected, invalid status rejected, audit mutation blocked).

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
- **Scope:** Complete Help Desk portal (patient lookup, appointment lists, assisted booking/rescheduling/cancellation, support tickets + messages, outbound templated email) and Admin portal (doctor onboarding review, doctor/patient/appointment/staff management, reassignment queue for deactivated doctors, failed notification monitor, read-only audit log viewer).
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
