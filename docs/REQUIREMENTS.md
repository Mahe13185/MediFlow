# MediFlow — Requirements Specification

This document separates **Confirmed Client Requirements** from **Working Engineering Assumptions** and **Open Client Questions**. No uncertain business rule or patient identity field is silently finalized.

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
| PT-03 | Capture patient identity information *(exact fields pending client sign-off — see Section 4)*. | Confirmed |
| PT-04 | Assign a unique internal patient identifier *(format such as MRN/UHID is pending client confirmation in Q2)*. | Confirmed |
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
| HD-08 | Track support requests / tickets. | Confirmed |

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
| AS-02 | Default consultation slot duration is 15 or 30 minutes, configurable per doctor schedule. | Phases 3, 7 |
| AS-03 | Patients must verify their email before booking appointments or uploading documents. | Phases 4, 5, 7 |
| AS-04 | One patient account maps to one patient record in v1 (dependent/family profiles are deferred unless requested). | Phases 3, 5 |
| AS-05 | Help Desk staff may view *minimum necessary* patient demographics, appointments, and support tickets, **not** clinical/medical document contents unless explicitly authorized. | Phases 4, 10, 11 |
| AS-06 | An appointment booked less than 24 hours before start time receives a booking confirmation email immediately, and **no** redundant 24-hour reminder email. | Phase 8 |
| AS-07 | Maximum upload file size is 10 MB per document; allowed MIME types are `application/pdf`, `image/jpeg`, `image/png`, `image/webp`. | Phase 11 |
| AS-08 | Rescheduling preserves the original appointment record with status `rescheduled` linked to the newly created `confirmed` appointment inside one atomic transaction. | Phases 3, 7 |
| AS-09 | Walk-in / phone patients assisted by Help Desk may need an admin/staff-assisted patient creation path even if the patient has no email yet (marked as open question below). | Phases 5, 10 |
| AS-10 | Only one hospital location is modeled in v1. | Phase 3 |
| AS-11 | Transactional email provider recommendation is **Resend** (client requested *"such as Resend"*; swappable behind outbox worker — see `ADR-11`). | Phase 8 |
| AS-12 | Frontend tooling uses Vite + React Router + TanStack Query + React Hook Form + Zod (client specified React, TypeScript, Tailwind CSS, `shadcn/ui`). | Phase 2 |
| AS-13 | Default hospital-wide holidays are modeled in `doctor_unavailability` with `doctor_id IS NULL`. | Phases 3, 7 |
| AS-14 | Example identifiers (`MF-2026-000123`, `DR-0042`, `APT-2026-000841`, `HD-2026-000105`), `consultation_duration_minutes DEFAULT 20`, `max_attempts = 5`, and `60–120 s` signed download URL TTL are proposed engineering defaults pending client sign-off. | Phases 3, 8, 11 |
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

These must be resolved with the hospital stakeholders and legal counsel before locking final schemas or policies:

### Patient Identity & Registration
1. **Exact patient identity fields:** Which fields are mandatory at signup vs optional/intake (e.g., legal name, DOB, gender, mobile number, address, emergency contact, blood group, government ID)? *Do not store Aadhaar/PAN/government IDs unless legally justified and specifically safeguarded.*
2. **Patient identifier format:** Desired format for the unique internal patient ID / MRN / UHID (e.g., `MF-2026-000123`, hospital prefix, length, check digit, or migration from an existing legacy system)?
3. **Family / dependent accounts:** Can a single email/account book on behalf of children or elderly parents?
4. **Walk-in / no-email patients:** Must Help Desk register patients who do not have an email address? How should verification/notifications behave for them?

### Scheduling & Appointment Policies
5. **Hospital hours & multiple locations:** Single building or multiple campuses/wings? What are standard OPD hours, weekends, and public holiday calendars?
6. **Slot duration & buffers:** Fixed per department, fixed per doctor, or variable by appointment type (e.g., New Visit vs Follow-up)? Any mandatory buffer time between consultations?
7. **Booking horizon:** Minimum lead time before booking (e.g., 1 hour / 2 hours) and maximum advance window (e.g., 30 / 60 / 90 days)?
8. **Cancellation & reschedule policy:** Cutoff window (e.g., 2 hours / 24 hours before slot)? Maximum number of reschedules per appointment? Late-cancellation handling?
9. **Doctor unavailability & deactivation handling:** Should existing future appointments of a deactivated/on-leave doctor be (a) left for manual Help Desk reassignment/cancellation, (b) automatically cancelled with email alert, or (c) flagged with suggested alternative doctors?
10. **Operational statuses:** Should the hospital track `checked_in`, `in_consultation`, `completed`, and `no_show` statuses in v1?

### Doctor Onboarding & Help Desk
11. **Doctor onboarding credentials:** Required fields and verification documents (e.g., NMC / State Medical Council registration number, degrees, specialty, ID proof)? Can doctors self-edit schedules directly or do changes require Admin approval?
12. **Help Desk access to documents:** Can Receptionist / Help Desk staff upload patient documents? Can they view/download medical PDFs/images, or only see metadata/file existence?
13. **Support ticket scope:** Are tickets initiated only internally by Help Desk, or can patients also submit support requests from the Patient Portal?

### Communication, Compliance & Operations
14. **Reminder & email preferences:** Are additional reminders needed (e.g., 2 hours before)? Any SMS/WhatsApp requirement later? Custom hospital sending domain (e.g., `appointments@hospital.org`) for Resend SPF/DKIM/DMARC?
15. **Retention & compliance:** Required retention periods for patient profiles, appointments, documents, and audit logs under the hospital's legal/clinical policy? Who is the designated **Grievance Officer / Data Protection Officer** under the DPDP Act?
16. **ABDM / ABHA & existing systems:** Any requirement to integrate with ABHA IDs or export/import data from an existing HMIS/HIS?
17. **Languages:** English only for v1, or regional language support (e.g., Hindi/Marathi/etc.)?
18. **Document upload actors & categories:** Who is permitted to upload documents (patients, doctors, Help Desk, or all)? Which document categories are required, and is `id_document` needed at all?
19. **Doctor reactivation & schedule editing impact:** Can a deactivated doctor ever be reactivated? When a doctor modifies or removes future recurring schedule hours that already have `confirmed` bookings, should the change be blocked or flag impacted appointments for reassignment?
20. **Patient self-overlap / concurrent visits:** Can a single patient record hold two overlapping confirmed appointments (e.g., back-to-back diagnostics or family bookings under Q3)? Determines whether `no_overlapping_patient_appointments` is unconditionally enforced.
21. **Operational policies & admin tiers:** Can doctors ever cancel/reschedule appointments directly? How long after a `completed` visit should a doctor retain read access to patient profiles/documents (historical doctor access window — indefinite, 90 days, 1 year, or active care only)? Should `license_number` be visible on the public doctor directory? Are multiple Admin permission tiers (e.g., Super Admin vs. Operations Admin) required? What are the hospital's RPO/RTO expectations?
