# MediFlow — Requirements Specification

This document separates **Confirmed Client Requirements** from **User-Preferred Proposals** (tracked in [CLIENT_DECISION_REGISTER.md](file:///Users/mahendra/AI/MediFlow/docs/CLIENT_DECISION_REGISTER.md), *pending hospital/client sign-off*), **Working Engineering Assumptions**, and **Open Client Questions**. No uncertain business rule or patient identity field is silently finalized as approved hospital policy.

---

## 1. Confirmed Functional Requirements

### 1.1 Doctor Management (`DR`)

| ID | Requirement | Status |
| --- | --- | --- |
| DR-01 | Administrator can directly add a doctor to the hospital. | Confirmed |
| DR-02 | Doctors can submit an onboarding application. | Confirmed |
| DR-03 | Administrator can approve or reject doctor onboarding applications. | Confirmed |
| DR-04 | Approved/added doctors can log in securely. | Confirmed |
| DR-05 | Doctor availability (recurring schedule/slots) can be managed. | Confirmed |
| DR-06 | Doctor leave, holidays, and ad-hoc unavailability can be managed. | Confirmed |
| DR-07 | Administrator can deactivate a doctor. | Confirmed |
| DR-08 | Deactivated doctors cannot receive new appointment bookings. | Confirmed |
| DR-09 | Existing appointments belonging to a deactivated doctor must be handled appropriately (never orphaned or silently deleted). | Confirmed |

### 1.2 Patient Management (`PT`)

| ID | Requirement | Status |
| --- | --- | --- |
| PT-01 | New patients can self-register using an email address. | Confirmed |
| PT-02 | Email verification is required for patient accounts *(exact gating — e.g., blocking booking/uploads until verified — is engineering assumption `AS-03`)*. | Confirmed |
| PT-03 | Capture patient identity information *(preferred fields recorded in Decision 1: full legal name, DOB, email [online], mobile; optional: gender, address, emergency contact, blood group; no Aadhaar/PAN by default — pending hospital/client sign-off)*. | Confirmed *(field details proposed)* |
| PT-04 | Assign a unique internal patient identifier *(preferred format: `MF-YYYY-000001` generated safely at DB level, Decision 2 — pending hospital/client sign-off)*. | Confirmed *(format proposed)* |
| PT-05 | Secure patient login (and logout / password reset). | Confirmed |
| PT-06 | Patient can view and manage their profile (subject to immutable/restricted identity fields). | Confirmed |
| PT-07 | Patient can view their appointment history *(status representation such as `rescheduled` row is engineering assumption `AS-08`)*. | Confirmed |

### 1.3 Appointment Management (`AP`)

| ID | Requirement | Status |
| --- | --- | --- |
| AP-01 | Display doctor availability accurately, excluding booked slots, leave, holidays, and deactivated doctors. | Confirmed |
| AP-02 | Patients (and authorized staff on their behalf) can book an appointment. | Confirmed |
| AP-03 | **Automatic confirmation:** Successful server-side booking and atomic slot reservation immediately sets status to `CONFIRMED`. Normal bookings do **not** require manual admin approval. | Confirmed |
| AP-04 | Prevent duplicate and overlapping bookings using **database-level concurrency protection**. | Confirmed |
| AP-05 | Send an email confirmation after successful booking. | Confirmed |
| AP-06 | Send a reminder email 24 hours before the appointment. | Confirmed |
| AP-07 | Cancelled appointments must **not** receive reminders. | Confirmed |
| AP-08 | A failed email must **not** invalidate or roll back an already committed appointment. | Confirmed |
| AP-09 | Patients can cancel their own appointments (policy window pending client sign-off). | Confirmed |
| AP-10 | Administrators (and authorized help desk staff) can cancel appointments. | Confirmed |
| AP-11 | Patients can reschedule their appointments while preserving historical records. | Confirmed |
| AP-12 | Suggest alternative available time slots *(when triggered — e.g., rescheduling, booking collisions, doctor unavailability — is refined in `APPOINTMENT_WORKFLOW.md`)*. | Confirmed |
| AP-13 | Preserve full appointment history (status transitions, reschedules, cancellations, actors, timestamps). | Confirmed |

### 1.4 Document Management (`DM`)

| ID | Requirement | Status |
| --- | --- | --- |
| DM-01 | Support PDF document upload. | Confirmed |
| DM-02 | Support scanned document / image upload *(specific allowed MIME types/formats are assumption `AS-07`)*. | Confirmed |
| DM-03 | Store documents securely in private storage. | Confirmed |
| DM-04 | Associate documents with a patient (and optionally an appointment). | Confirmed |
| DM-05 | Enforce permission-controlled access via server authorization and short-lived signed download URLs. | Confirmed |

### 1.5 Help Desk (`HD`)

| ID | Requirement | Status |
| --- | --- | --- |
| HD-01 | Dedicated Help Desk portal for Receptionist / Help Desk staff. | Confirmed |
| HD-02 | Patient identification and lookup. | Confirmed |
| HD-03 | View patient appointment lists. | Confirmed |
| HD-04 | Send email communication to patients. | Confirmed |
| HD-05 | Assist patients with booking appointments. | Confirmed |
| HD-06 | Assist patients with rescheduling appointments. | Confirmed |
| HD-07 | Assist patients with cancelling appointments. | Confirmed |
| HD-08 | Track support requests / tickets. | **Deferred to Future Release** *(Decision 13 — user-preferred proposal, pending sign-off)* |

### 1.6 Administration (`AD`)

| ID | Requirement | Status |
| --- | --- | --- |
| AD-01 | Doctor onboarding review and management. | Confirmed |
| AD-02 | Doctor management (directory, profiles, status, departments). | Confirmed |
| AD-03 | Patient management (lookup, account oversight, status handling). | Confirmed |
| AD-04 | Appointment management (oversight, cancellation, reassignment). | Confirmed |
| AD-05 | Doctor availability & leave management. | Confirmed |
| AD-06 | Doctor deactivation workflow. | Confirmed |
| AD-07 | Help desk oversight & staff management. | Confirmed |
| AD-08 | Administrative activity / audit logs. | Confirmed |

---

## 2. Working Engineering Assumptions

These assumptions enable sound architectural design without blocking Phase 1. Each must be validated with the client before the relevant implementation phase begins.

| ID | Assumption | Impacted Phases |
| --- | --- | --- |
| AS-01 | Hospital operates in a single timezone (`Asia/Kolkata`, IST); all DB timestamps are stored as `timestamptz` (UTC). | Phases 3, 7, 8 |
| AS-02 | Consultation durations **15, 30, and 60 minutes** are proposed (Decision 6 — *pending hospital/client sign-off*), selectable per doctor. **Default buffer: 10 minutes, Admin-configurable** (`C-04` — preferred initial value, *pending hospital approval*). | Phases 3, 7 |
| AS-03 | Patients must verify their email before booking appointments or uploading documents *(online self-registration requires email per Decision 4; Help Desk walk-in patients without email are supported without email notifications)*. | Phases 4, 5, 7 |
| AS-04 | **Superseded by Decision 3 (pending sign-off):** Prior assumption of 1 account = 1 patient is replaced by proposed family/dependent accounts with independent `patient_id`s, isolated records/history, and permission-controlled access (`patient_account_access` — see `C-03`). | Phases 3, 5 |
| AS-05 | **Superseded by Decision 12 (pending sign-off):** Prior default assumed Help Desk sees document metadata only. Decision 12 proposes Help Desk view/download access to patient-uploaded medical documents under authenticated role control, private storage, and audit logging — **pending legal/compliance confirmation of "legitimate support needs" (`C-02`)**. | Phases 4, 10, 11 |
| AS-06 | An appointment booked less than 24 hours before start time receives a booking confirmation email immediately, and **no** redundant 24-hour reminder email. | Phase 8 |
| AS-07 | Maximum upload file size is 10 MB per document; allowed MIME types are `application/pdf`, `image/jpeg`, `image/png`, `image/webp`. | Phase 11 |
| AS-08 | Rescheduling preserves the original appointment record linked to the newly created `confirmed` appointment inside one atomic transaction. **`C-01` proposed resolution:** retain `rescheduled` as an **internal database status** while keeping the 6 main patient-facing statuses (`confirmed`, `checked_in`, `in_consultation`, `completed`, `cancelled`, `no_show`); UI communicates rescheduled state without exposing internal implementation details *(pending hospital/client sign-off)*. | Phases 3, 7 |
| AS-09 | Walk-in / phone patients assisted by Help Desk may be registered **without email** (mobile mandatory — Decision 4, *user-preferred proposal pending sign-off*). Email notifications are skipped when no email exists. | Phases 5, 10 |
| AS-10 | One physical hospital location with central operating hours (no multi-branch features — Decision 5, *user-preferred proposal pending sign-off*). | Phase 3 |
| AS-11 | Transactional email provider recommendation is **Resend** (client requested *"such as Resend"*; swappable behind outbox worker — see `ADR-11`). Non-essential communication preferences remain separate (Decision 14). | Phase 8 |
| AS-12 | Frontend tooling uses Vite + React Router + TanStack Query + React Hook Form + Zod (client specified React, TypeScript, Tailwind CSS, `shadcn/ui`). | Phase 2 |
| AS-13 | Default hospital-wide holidays are modeled in `doctor_unavailability` with `doctor_id IS NULL`. | Phases 3, 7 |
| AS-14 | `MF-YYYY-000001` is proposed for patient IDs (Decision 2); other example codes (`DR-0042`, `APT-2026-000841`), `max_attempts = 5`, and `60–120 s` signed download URL TTL are proposed engineering defaults pending client sign-off. | Phases 3, 8, 11 |
| AS-15 | **Proposed performance & security targets (not client SLAs):** slot availability `< 300 ms (p95)` for 30-day window; password min 10–12 chars; cron polling every 1–5 min; RPO ≤ 5 min DB / ≤ 24 h Storage; RTO ≤ 2 h. | Phases 7, 8, 12 |

---

## 3. Non-Functional Requirements (`NFR`)

- **Reliability & Integrity:** Zero double bookings under concurrent load (`btree_gist` exclusion constraint + transactional RPC). Outbox pattern guarantees email failures never roll back appointments.
- **Security:** Supabase RLS enabled on 100% of public tables; private Storage buckets only; no `service_role` key in client bundle; server-side validation via Zod/Deno + PostgreSQL constraints; append-only audit logs.
- **Performance *(Proposed Engineering Target)*:** Slot availability queries return in < 300 ms (p95) for typical 30-day windows via indexed range queries; frontend lazy-loads portal bundles by role.
- **Accessibility:** WCAG 2.1 Level AA compliance across patient-facing and staff-facing flows; full keyboard operability for date/slot selection and modal workflows.
- **Maintainability:** Strict TypeScript (`strict: true`), modular feature folders, SQL migrations as single source of truth, automated unit/integration tests for booking concurrency, RLS, and workflow state transitions.
- **Observability:** Structured logging in Edge Functions, delivery status tracking in `notifications`, administrative visibility into failed notifications and audit events.
- **Backup & Recovery:** Daily automated PostgreSQL backups + Point-in-Time Recovery (PITR) on production Supabase plan, with documented periodic restore drills.
- **Data Residency & Compliance:** Recommend Supabase Mumbai (`ap-south-1`, *pending client confirmation*); align controls with India's Digital Personal Data Protection Act, 2023 (DPDP Act) subject to legal counsel review.

---

## 4. Open Client Questions (Blocking Before Affected Phases)

> Full preferred proposals from round 1 of discussions (Decisions 1–17) are tracked in [CLIENT_DECISION_REGISTER.md](file:///Users/mahendra/AI/MediFlow/docs/CLIENT_DECISION_REGISTER.md) as **`User-preferred proposal — pending hospital/client sign-off`**. Questions below remain open or require hospital confirmation before locking final schemas or policies:

### Patient Identity & Registration
1. **Exact patient identity fields *(Proposal: Decision 1)*:** Preferred required = full legal name, DOB, email (online), mobile; optional = gender, address, emergency contact, blood group; no Aadhaar/PAN by default. *Still open:* hospital sign-off, gender options, mobile format/OTP verification, and legal basis if any government ID is ever requested.
2. **Patient identifier format *(Proposal: Decision 2)*:** Preferred = `MF-YYYY-000001`. *Still open:* annual sequence reset vs. continuous sequence, and legacy MRN mapping/import.
3. **Family / dependent accounts *(Proposal: Decision 3 / `C-03`)*:** Minors managed by authorized parent/guardian; **adult dependents do NOT automatically grant full access** — requires explicit, revocable, auditable authorization. *Still open (pending hospital/legal review):* exact age-transition rules when a minor reaches adulthood, verifiable DPDP guardian consent, adult authorization proof, and max dependents per account.
4. **Walk-in / no-email patients *(Proposal: Decision 4)*:** Preferred = Help Desk registers without email (mobile mandatory); no email notifications attempted. *Still open:* claiming an online account later and future SMS/phone reminders.

### Scheduling & Appointment Policies
5. **Hospital hours & multiple locations *(Proposal: Decision 5)*:** Preferred = single physical hospital, no branches, central operating hours. *Still open:* exact daily OPD hours, weekends, public holiday calendar, exception handling.
6. **Slot duration & buffers *(Proposal: Decision 6 / `C-04`)*:** Preferred = 15/30/60 min doctor-configurable options; **default buffer 10 minutes** (Admin-configurable, preferred initial value *pending hospital approval*). Independent constraints: doctor overlap includes buffer; patient overlap uses actual `patient_id` even across different doctors; different doctors never block each other. *Still open:* appointment-type mapping, slot-grid step rule, and formal buffer approval.
7. **Booking horizon *(Proposal: Decision 7)*:** Preferred = 30-day default max, Admin-configurable. *Still open:* minimum booking lead time and Admin configuration bounds.
8. **Cancellation & reschedule policy *(Proposal: Decision 8)*:** Preferred = 6-hour patient cutoff (Admin/Help Desk inside 6 hrs), max 2 patient-initiated reschedules. *Still open:* whether 2-reschedule cap accumulates across reschedule chains, and interaction with Decision 10 (`C-01`).
9. **Doctor unavailability & deactivation handling *(Proposal: Decision 9)*:** Preferred = immediately block new bookings, preserve existing `confirmed` appointments, notify affected patients, Admin/Help Desk resolves via reschedule/cancel. *Still open:* patient notification timing and cutoff waiver confirmation.
10. **Operational statuses *(Proposal: Decision 10 / `C-01`)*:** 6 main patient-facing statuses (`confirmed`, `checked_in`, `in_consultation`, `completed`, `cancelled`, `no_show`) plus **internal DB status `rescheduled`** on superseded rows linking to their replacement. *Still open:* Admin audited terminal-state override.

### Doctor Onboarding & Help Desk
11. **Doctor onboarding credentials *(Proposal: Decision 11 / `C-05`)*:** Profile submission + optional photo & optional credential proofs (private storage); Admin approval; independent post-approval edits validated against hospital hours **and existing `confirmed` appointments — conflicting schedule changes are BLOCKED** until affected appointments are resolved. *Still open:* **hospital credential verification SOP** and public `license_number` visibility.
12. **Help Desk access to documents *(Proposal: Decision 12 / `C-02`)*:** Help Desk can view & download patient-uploaded medical documents under authenticated RBAC, private storage, and **initial-release audit logging (`staff_id`, `patient_id`, `document_id`, `action`, `timestamp`)**. **Mandatory access-reason prompts are deferred to a future release.** *Still open:* legal/compliance sign-off on minimum-necessary PHI posture.
13. **Support ticket scope *(Proposal: Decision 13)*:** Preferred = **excluded from initial release (deferred)**. *Still open:* confirm interim MVP tracking for Help Desk follow-ups.

### Communication, Compliance & Operations
14. **Reminder & email preferences *(Proposal: Decision 14)*:** Preferred = transactional confirmation, 24h reminder, cancellation, reschedule; non-essential preferences kept separate; email failure never rolls back booking. *Still open:* Resend sign-off, sending domain DNS (`SPF`/`DKIM`/`DMARC`), `< 24h` reminder skip (`AS-06`), SMS/WhatsApp later.
15. **Retention & compliance *(Proposal: Decision 15)*:** Preferred = retention periods **pending legal/management review** (no invented durations); no auto-delete on deactivation; keep RBAC & audit logging. *Still open:* retention durations, privacy notice, DPDP Grievance Officer / DPO, deletion vs. clinical retention laws.
16. **ABDM / ABHA & existing systems *(Proposal: Decision 16)*:** **Undecided.** Do not integrate or collect ABHA IDs by default.
17. **Languages *(Proposal: Decision 17)*:** Preferred = **English only** in initial release; additional languages deferred.
18. **Document upload actors & categories:** Who is permitted to upload documents (patients, doctors, Help Desk, or all)? Which document categories are required, and is `id_document` needed at all?
19. **Doctor reactivation:** Can a deactivated doctor ever be reactivated? *(Conflicting schedule edits are proposed to be **blocked** under `C-05`, pending hospital sign-off.)*
20. **Patient self-overlap / concurrent visits (`C-04`):** Proposed rule blocks overlapping `confirmed` appointments for the same `patient_id` even across different doctors (dependents checked independently). *Still open:* confirm whether back-to-back/simultaneous diagnostics ever require an exception, and confirm patient overlap uses `[slot_start, slot_end)` rather than doctor buffer time.
21. **Operational policies & admin tiers:** Can doctors ever cancel/reschedule appointments directly? How long after a `completed` visit should a doctor retain read access to patient profiles/documents (historical doctor access window — indefinite, 90 days, 1 year, or active care only)? Should `license_number` be visible on the public doctor directory? Are multiple Admin permission tiers (e.g., Super Admin vs. Operations Admin) required? What are the hospital's RPO/RTO expectations?


---

## Phase 6 Milestone 1 — Doctor Onboarding Implementation Notes

- **Public Application (`/apply-doctor`):** Collects full name, email, mobile number, active department (via `public_departments_view`), specialization, qualifications, medical registration number, years of experience, and optional professional summary. Optional profile photo and registration/qualification proof uploads are deferred until Phase 11 secure private Storage upload flows are implemented. Aadhaar and PAN are excluded.
- **Admin Review Queue (`/admin/doctors`):** Active Administrators only (Help Desk, Doctor, Patient, and anonymous callers are denied at PostgreSQL level). Supports status filters (`pending`, `approved`, `rejected`, `all`), explicit confirmation before approving/rejecting, mandatory rejection reason (≥ 5 characters), and previous-decision visibility.
- **Account Provisioning Separation:** Application approval does **not** automatically create a Doctor account. Provisioning is executed idempotently through the trusted `provision-doctor` Edge Function (`service_role` server-side only) and `service_role`-restricted PostgreSQL RPCs. Failed provisioning leaves the application `approved` with `provisioning_status = 'failed'` for safe retry.
- **Public Visibility (Decision 21):** `public_doctors_view` continues to hide `license_number` and only exposes `status = 'active'` doctors with `accepts_bookings = true`.
- **Open Hospital Input:** Exact **credential verification SOP** remains pending hospital approval *(User-preferred proposal — pending hospital/client sign-off)*.
