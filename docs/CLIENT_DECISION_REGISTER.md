# MediFlow — Client Decision Register

> **Governance Notice:** The 17 entries recorded in Section 1 reflect the **project owner's current preferred requirements** from the first round of business-requirement discussions.
> They are **NOT** officially approved hospital or client policies yet. Every item carries the status:
> **`User-preferred proposal — pending hospital/client sign-off`**.

---

## 1. Preferred Decisions From Discussion (Items 1–17)

| # | Topic | Agreed Preferred Direction | Impacted Modules / Docs | Approval Status | Remaining Clarification |
| --- | --- | --- | --- | --- | --- |
| **1** | Patient registration & identity fields | **Required:** Full legal name, date of birth, email (for online self-registration), mobile number. **Optional:** Gender, address, emergency contact, blood group. Do **not** collect Aadhaar or PAN by default. | Auth, Patients, `DATABASE_DESIGN.md`, `REQUIREMENTS.md`, `SECURITY.md` | User-preferred proposal — pending hospital/client sign-off | Confirm legal basis for any future government ID request; confirm gender options & mobile phone format/verification (e.g., OTP vs. unverified string). |
| **2** | Patient ID format | `MF-YYYY-000001` (e.g., `MF-2026-000123`) with **annual sequence reset** (Decision 18). Generate safely at database level (`patient_id_counters` keyed by `year`) preventing duplicates under concurrent registration. | Patients, `DATABASE_DESIGN.md`, `API_SPECIFICATION.md` | User-preferred proposal — pending hospital/client sign-off | Confirm whether legacy hospital MRNs require mapping/import. |
| **3** | Family & dependent accounts | Primary account can manage family members/dependents. Each dependent gets an independent `patient_id` (`MF-YYYY-XXXXXX`), separate medical records, and separate appointment history. **Updated (`C-03`):** minors managed by authorized parent/guardian; **adult dependents do NOT automatically grant full access** — requires explicit, revocable, auditable authorization; transition rules when a minor reaches adulthood must be defined. | Auth, Patients, Appointments, Documents, `DATABASE_DESIGN.md`, `USER_ROLES_AND_PERMISSIONS.md`, `SECURITY.md` | User-preferred proposal — pending hospital/client sign-off | Exact legal age-transition, DPDP verifiable consent rules, adult authorization workflow, and max dependents per account — **pending hospital/legal review** (do not invent rules). |
| **4** | Patients without email | Online self-registration requires email. Help Desk can register patients without email; mobile number is **mandatory** for Help Desk registration. System must support patients unable to receive email notifications. | Patients, Help Desk, Notifications, `DATABASE_DESIGN.md`, `NOTIFICATION_WORKFLOW.md`, `API_SPECIFICATION.md` | User-preferred proposal — pending hospital/client sign-off | Confirm whether walk-in patients can later link an email/online login account, and whether phone/SMS reminders are needed later if email is absent. |
| **5** | Hospital location & operating hours | One physical hospital location (no multi-branch/branch-selection features). Central hospital operating hours apply; doctor availability must stay within central operating hours. | Scheduling, Doctors, Admin, `DATABASE_DESIGN.md`, `APPOINTMENT_WORKFLOW.md` | User-preferred proposal — pending hospital/client sign-off | Exact daily OPD operating hours, weekend schedule, holiday calendar, and whether exceptions exist (e.g., after-hours emergencies). |
| **6** | Appointment duration & buffers | Support **15-minute, 30-minute, and 60-minute** options. Doctors configure which durations they offer; patients select from offered options. Availability and duration must jointly generate bookable slots. **Updated (`C-04`):** default buffer **10 minutes** (Admin-configurable, preferred initial value pending hospital approval). Doctor A 10:00–10:30 blocks Doctor A until 10:40; buffers never block other doctors. Enforced on every DB write path. | Doctors, Appointments, `DATABASE_DESIGN.md`, `APPOINTMENT_WORKFLOW.md`, `API_SPECIFICATION.md`, `ARCHITECTURE_DECISIONS.md` | User-preferred proposal — pending hospital/client sign-off | Confirm whether durations map to appointment types, slot-grid step rule (e.g., 15-min grid), and formal hospital approval of the 10-minute default buffer. |
| **7** | Booking advance period | Default maximum: **30 days**, **Admin-configurable**. | Appointments, Admin, `DATABASE_DESIGN.md`, `APPOINTMENT_WORKFLOW.md` | User-preferred proposal — pending hospital/client sign-off | Confirm **minimum lead time** before slot start (e.g., 30 min / 1 hr / 2 hrs) and upper/lower Admin configuration bounds. |
| **8** | Cancellation & rescheduling | Patients may cancel or reschedule up to **6 hours** before an appointment. Within 6 hours, Admin or Help Desk handles changes. **Maximum 2 patient-initiated reschedules** per appointment. Preserve complete appointment history. | Appointments, Help Desk, Admin, `DATABASE_DESIGN.md`, `APPOINTMENT_WORKFLOW.md`, `API_SPECIFICATION.md` | User-preferred proposal — pending hospital/client sign-off | Clarify whether rescheduling *resets* or *accumulates* the 2-reschedule limit across chains (A→B→C), whether late/no-show fees apply later, and exact interaction with Decision 10's 6-status list (see Section 5 conflicts). |
| **9** | Doctor deactivation & leave | Immediately block new bookings. Preserve existing `confirmed` appointments (never silently delete or orphan). Notify affected patients. Admin/Help Desk resolves via rescheduling with another suitable doctor or cancelling. Payment refunds apply only if payments are added later. | Doctors, Appointments, Notifications, Help Desk, Admin, `DATABASE_DESIGN.md`, `APPOINTMENT_WORKFLOW.md` | User-preferred proposal — pending hospital/client sign-off | Confirm wording/timing of affected-patient notification (immediate vs. after Help Desk calls), and whether cutoff waivers always apply to impacted appointments. |
| **10** | Appointment statuses | **Updated (`C-01`):** Keep 6 main patient-facing statuses (`confirmed`, `checked_in`, `in_consultation`, `completed`, `cancelled`, `no_show`). Retain `rescheduled` as an **internal database status** for superseded rows linking to their replacement (`rescheduled_to_id`). UI communicates "Rescheduled" cleanly without exposing internal implementation details. | Appointments, Portals, `DATABASE_DESIGN.md`, `APPOINTMENT_WORKFLOW.md`, `USER_ROLES_AND_PERMISSIONS.md`, `API_SPECIFICATION.md` | User-preferred proposal — pending hospital/client sign-off | Confirm whether Admin needs an audited terminal-state correction override (e.g., accidental `no_show`). |
| **11** | Doctor onboarding & schedule autonomy | Doctors submit professional profile: name, contact details, medical registration number, qualifications, specialization, experience. **Optional:** profile photo, registration/qualification proof uploads. Admin approves/rejects. Only approved, active doctors receive bookings. **Updated (`C-05`):** approved doctors independently edit schedules validated against hospital hours **and existing `confirmed` appointments**; **conflicting schedule changes are BLOCKED** until affected appointments are resolved. Never silently invalidate `confirmed` bookings. | Doctors, Admin, Storage, `DATABASE_DESIGN.md`, `APPOINTMENT_WORKFLOW.md`, `USER_ROLES_AND_PERMISSIONS.md`, `SECURITY.md` | User-preferred proposal — pending hospital/client sign-off | Hospital must define its **professional credential verification SOP** (since proof uploads are optional) and confirm whether `license_number` is publicly displayed. |
| **12** | Help Desk document permissions | **Updated (`C-02`):** Help Desk staff **can view and download** patient-uploaded medical documents under authenticated RBAC, private storage, default-deny `storage.objects`, and short-lived signed URLs. Initial release **audits `staff_id`, `patient_id`, `document_id`, `action`, and `timestamp`**. **Mandatory access-reason prompts are deferred to a future release.** | Documents, Help Desk, `USER_ROLES_AND_PERMISSIONS.md`, `SECURITY.md`, `API_SPECIFICATION.md` | User-preferred proposal — pending hospital/client sign-off | Legal/compliance sign-off on broad Help Desk clinical document access and future-release access-reason prompt policy. |
| **13** | Support tickets | **Excluded from the initial release (MVP).** Recorded as a future-release feature. Initial Help Desk scope retains patient lookup and appointment assistance. | Help Desk, `REQUIREMENTS.md`, `DATABASE_DESIGN.md`, `API_SPECIFICATION.md`, `DEVELOPMENT_ROADMAP.md` | User-preferred proposal — pending hospital/client sign-off | Confirm how Help Desk logs informal call notes/email follow-ups in MVP without a ticket system (e.g., outbound email log only in `notifications`). |
| **14** | Transactional email notifications | Required: appointment confirmation, 24-hour reminder, cancellation notice, rescheduling notice. Keep non-essential communication preferences separate. Email failure must never roll back a confirmed appointment. | Notifications, `NOTIFICATION_WORKFLOW.md`, `DATABASE_DESIGN.md`, `REQUIREMENTS.md` | User-preferred proposal — pending hospital/client sign-off | Confirm email provider choice (`Resend` recommended in `ADR-11`), hospital sending domain (`SPF`/`DKIM`/`DMARC`), `< 24h` reminder suppression rule (`AS-06`), and whether any additional reminders or SMS/WhatsApp are desired later. |
| **15** | Data retention & privacy | Retention periods are **pending hospital management and legal review** — do **not** invent durations. Do **not** auto-delete medical records on account deactivation. Keep RBAC and audit logging. Privacy policy and legal governance remain open. | Governance, Security, DB, `SECURITY.md`, `DEPLOYMENT_AND_ENVIRONMENTS.md` | User-preferred proposal — pending hospital/client sign-off | Final retention schedule per record type (profiles, appointments, documents, audit logs), DPDP privacy notice text, designated Grievance Officer / DPO, and deletion/anonymization workflow vs. statutory medical record laws. |
| **16** | ABHA / ABDM | **Undecided.** Do **not** implement integration or collect ABHA identifiers by default. Keep open for future discussion. | Governance, Patients, `REQUIREMENTS.md`, `DATABASE_DESIGN.md` | User-preferred proposal — pending hospital/client sign-off | Hospital decision on future ABDM/ABHA milestone, consent flows, and HMIS/HIS interoperability. |
| **17** | Language | **English only** in the initial release. Additional languages deferred to future releases. | Frontend, Notifications, `REQUIREMENTS.md`, `DEVELOPMENT_ROADMAP.md` | User-preferred proposal — pending hospital/client sign-off | Confirm target regional languages (if any) for post-MVP planning. |

---

## 1B. Additional Decisions Through Decision 49 (Round 2 Consolidation)

> Every item below carries status **`User-preferred proposal — pending hospital/client sign-off`**. Do **not** treat these as officially approved hospital or legal policies. Unresolved hospital/legal details remain open without invented values.

| Topic | Agreed Preferred Direction | Impacted Modules / Docs | Approval Status | Remaining Clarification |
| --- | --- | --- | --- | --- |
| **Patient ID annual reset** | `MF-YYYY-000001` resets annually each calendar year via atomic DB counter. | DB, Patients | User-preferred proposal — pending hospital/client sign-off | Legacy MRN import/mapping. |
| **Reschedule chain cap** | Maximum **2 patient-initiated reschedules across the entire original appointment chain** (`original_appointment_id`, e.g., A → B → C). Staff/admin/deactivation reschedules do not consume patient quota. | DB, Appointments | User-preferred proposal — pending hospital/client sign-off | — |
| **Doctor historical medical-record access** | **Limited post-consultation period**, configurable by hospital (`hospital_settings.doctor_post_consult_access_days`). | DB, RBAC, Security | User-preferred proposal — pending hospital/client sign-off | **Exact duration** not yet set by hospital (left nullable/configurable). |
| **Public doctor registration number** | **Hidden** from public directory (`public_doctors_view`) until hospital confirms disclosure policy. | DB views, Doctors, Security | User-preferred proposal — pending hospital/client sign-off | Hospital disclosure policy. |
| **Admin role tiering** | **Single `admin` role** for MVP. | RBAC, Auth, DB | User-preferred proposal — pending hospital/client sign-off | Multi-tier admin deferred. |
| **Hospital operating hours** | **Monday–Saturday, 09:00–18:00**; **Sunday and hospital holidays closed**. | `hospital_settings`, Scheduling | User-preferred proposal — pending hospital/client sign-off | Hospital holiday calendar dates. |
| **Minimum advance booking** | **1 hour (60 minutes)** before slot start. | `hospital_settings`, Appointments | User-preferred proposal — pending hospital/client sign-off | — |
| **Appointment slot grid** | **Admin-configurable**, initially **15 minutes**. | `hospital_settings`, Scheduling | User-preferred proposal — pending hospital/client sign-off | — |
| **Guardian auto-revocation** | Guardian access **automatically revoked** at the legally applicable adulthood transition. | `patient_account_access`, Auth, Security | User-preferred proposal — pending hospital/client sign-off | **Exact legal age/consent/transition rules** pending legal review (no age hardcoded). |
| **Account deletion & deactivation** | Deactivate account and **retain records** according to approved policy (no hard deletion). | Patients, Security, DB | User-preferred proposal — pending hospital/client sign-off | Final legal retention schedule. |
| **Patient account reactivation** | Authorized **Help Desk / Admin** reactivates after identity verification. | Help Desk, Admin, Auth | User-preferred proposal — pending hospital/client sign-off | Identity verification SOP. |
| **Doctor reactivation** | **Admin** reviews existing profile and credentials before reactivating. | Admin, Doctors | User-preferred proposal — pending hospital/client sign-off | Credential verification SOP. |
| **Document upload config** | Configurable size & file types; initially **10 MB** and **PDF / JPG / JPEG / PNG** (`WebP` excluded from initial default). **No fixed document-count limit.** | `hospital_settings`, Documents, Storage | User-preferred proposal — pending hospital/client sign-off | Formal compliance sign-off (e.g., malware scanning). |
| **Patient document removal** | Soft removal (`archived` / `removed_at`); **does NOT permanently delete** the stored record/file. | Documents, Security, DB | User-preferred proposal — pending hospital/client sign-off | Retention purge rules. |
| **Document upload actors** | **Doctors** upload consultation-related documents; **patients** upload their own medical history. *(Help Desk upload scope remains unchanged/conditional pending sign-off.)* | Documents, RBAC | User-preferred proposal — pending hospital/client sign-off | Help Desk upload permission. |
| **Operational status ownership** | **Help Desk** manually checks in patients (`checked_in`). **Doctor** manually starts consultations (`in_consultation`), marks `completed`, and marks `no_show`. | Appointments, RBAC, Portals | User-preferred proposal — pending hospital/client sign-off | Admin error-correction override policy. |
| **Appointment history visibility** | Patients and doctors view their respective **historical appointment information indefinitely**, subject to approved retention policy. | Appointments, Portals, Security | User-preferred proposal — pending hospital/client sign-off | Legal retention policy. |
| **Cancellation & reschedule emails** | Sent to **both relevant parties** (patient **and** doctor, when email exists). | Notifications, Outbox | User-preferred proposal — pending hospital/client sign-off | Sending domain & provider sign-off. |
| **Doctor leave resolution workflow** | Doctor leave generates **patient notifications** and **Admin resolution tasks**. Alternative doctors suggested using **specialization, availability, and appointment duration**; **Admin confirms**; **patient must accept** proposed replacement. If rejected, **Help Desk / Admin manually assists**. | `resolution_tasks`, Appointments, Notifications, Admin, Help Desk | User-preferred proposal — pending hospital/client sign-off | Notification timing/wording. |
| **MVP channels & language** | **Email only**, **English only** for MVP. | Notifications, Frontend | User-preferred proposal — pending hospital/client sign-off | Future SMS/WhatsApp & i18n. |
| **Patient profile editing** | Patients independently update **contact details and address**; **identity field changes** (name, DOB) require verification. | Patients, Auth, Admin | User-preferred proposal — pending hospital/client sign-off | Identity verification SOP. |
| **Doctor profile editing** | Doctors independently update **contact details, photo, and experience**; **registration number, qualifications, and specialization** require **Admin approval** (`doctor_profile_change_requests`). | Doctors, Admin, DB | User-preferred proposal — pending hospital/client sign-off | — |

---

## 2. Open Questions Still Requiring Hospital Confirmation

These cannot be finalized solely by engineering:

1. **Exact OPD operating hours & holiday calendar** (Decision 5).
2. **Minimum booking lead time** & Admin advance-period bounds (Decision 7).
3. **Duration-to-appointment-type mapping** & **approved buffer duration** (Decision 6).
4. **Patient ID annual reset rule** vs. continuous sequence, plus legacy MRN import needs (Decision 2).
5. **Dependent legal rules & minor-to-adult transition (`C-03`):** Exact age-transition mechanics, verifiable DPDP guardian consent, and adult-dependent authorization proof — **pending hospital/legal review** (Decision 3).
6. **No-email patient account claiming** (linking an email later) & non-email communication channel (Decision 4).
7. **Reschedule chain quota semantics:** Confirm whether the 2-reschedule cap accumulates across multi-hop chains (A→B→C) and whether Admin needs an audited terminal-state override (Decisions 8 & 10).
8. **Hospital credential verification SOP** for doctors (since proof uploads are optional) (Decision 11).
9. **Help Desk document legal sign-off** (minimum-necessary PHI confirmation; mandatory access-reason prompt deferred to future release) (Decision 12 / `C-02`).
10. **Affected-patient notification timing** on doctor deactivation/leave (immediate notice vs. staff-coordinated outreach) (Decision 9).
11. **Doctor direct cancel/reschedule permissions** & **historical doctor access duration** after `completed` visits (Q21 in `REQUIREMENTS.md`).
12. **Public visibility of `license_number`** on the doctor directory & whether multiple Admin tiers (e.g., Super Admin) are required (Q21).
13. **Hosting region confirmation** (`ap-south-1` Mumbai recommended), **email provider sign-off** (`Resend` recommended) & custom sending domain DNS (Decision 14).
14. **Legal retention periods**, DPDP privacy notice, Grievance Officer / DPO identity, RPO/RTO SLA, and breach-notification protocol (Decision 15).
15. **ABHA / ABDM integration** (Decision 16) and **optional bot/CAPTCHA** on public doctor onboarding submissions.

---

## 3. Technical Recommendations Requiring Engineering Validation

These are engineering designs — not hospital business mandates — to validate during Phase 3–8 implementation:

- **Engineering validation:** Trigger-maintained `blocked_range tstzrange` column with `CHECK` constraint enforcing **doctor-level** buffer (`slot_end + buffer_minutes_snapshot`) across **every** DB write path (`ADR-10`), while keeping **patient-level** overlap strictly on `tstzrange(slot_start, slot_end, '[)')` so one doctor's buffer never blocks another doctor's availability.
- **Engineering validation:** Global lock hierarchy (`doctors` → `appointments` → `notifications`) for deadlock-free concurrency across booking, rescheduling, cancellation, deactivation, **and doctor schedule edits (`C-05`)** (`ADR-02`).
- **Engineering validation:** `patient_account_access` authorization table with revocable/auditable authorization fields supporting `C-03` minor vs. adult dependent boundaries without weakening per-patient isolation.
- **Engineering validation:** Scoped `(booked_by, idempotency_key)` + `request_fingerprint` (`ADR-13`).
- **Engineering validation:** `lock_token` fencing tokens + monotonic status updates + Svix HMAC raw-body verification (`ADR-14`).
- **Engineering validation:** Hardened `SECURITY DEFINER` pattern (`private` schema, `SET search_path = ''`, schema-qualified names, `REVOKE ALL`) (`ADR-09`).
- **Engineering validation:** Default-deny `storage.objects` RLS + Edge Function–brokered short-lived signed URLs (`60–120 s` download TTL) + mandatory audit log fields (`actor_id`, `patient_id`, `document_id`, `action`, `created_at`) (`ADR-06`, `C-02`).
- **Engineering validation:** Private Storage bucket (`patient-documents`) encrypted off-project backup replication (not covered by PostgreSQL backups/PITR).
- **Engineering validation:** Scheduled `pg_cron` polling interval (1–5 min proposed), exponential backoff (`2m → 10m → 30m → 2h → 6h`, `max_attempts = 5`), and `< 24h` reminder skip (`AS-06`).

---

## 4. Deferred Features (Excluded From Initial Release / MVP)

| Feature | Decision / Source | Target |
| --- | --- | --- |
| Support tickets & ticket message threads (`support_tickets`, `support_ticket_messages`) | Decision 13 | Future release |
| Mandatory Help Desk document access-reason prompt | `C-02` / Decision 12 | Future release *(basic audit log retained in MVP)* |
| Multi-language / internationalization (i18n) | Decision 17 | Future release |
| ABHA / ABDM integration & identifier collection | Decision 16 | Undecided / future discussion |
| Online payments & automated refund processing | Decision 9 & Non-goals | Future release (if requested) |
| SMS / WhatsApp notifications | Decision 14 / Open Q14 | Future release (if requested) |
| Multi-branch / multi-hospital support | Decision 5 & `ADR-01` | Out of scope (single hospital) |
| Non-essential promotional/marketing email campaigns | Decision 14 | Future release (separate opt-in preference required) |
| Malware antivirus scanning pipeline on uploaded docs | `SECURITY.md` hardening option | Post-v1 hardening option (pending hospital compliance) |

---

## 5. Conflict Resolution Tracking (`C-01` – `C-06`)

> All directions below are **`User-preferred proposal — pending hospital/client sign-off`** (no official hospital approval claimed).

| ID | Topic | Proposed Resolution Direction | Status | Remaining Legal / Hospital Question |
| --- | --- | --- | --- | --- |
| **C-01** | **Rescheduled appointment status** | Retain `rescheduled` as an **internal database status** for superseded rows linking to their replacement (`rescheduled_to_id` / `rescheduled_from_id`). Preserve original history. Keep the 6 main patient-facing statuses (`confirmed`, `checked_in`, `in_consultation`, `completed`, `cancelled`, `no_show`); UI communicates rescheduled state without exposing internal implementation details. | User-preferred proposal — pending hospital/client sign-off | Confirm whether Admin needs an audited terminal-state override. |
| **C-02** | **Help Desk document access reason** | Help Desk can view & download patient documents under authenticated RBAC, private storage, default-deny `storage.objects`, and short-lived signed URLs. **MVP retains audit logging** for `staff_id`, `patient_id`, `document_id`, `action`, and `timestamp`. **Mandatory access-reason prompts are deferred** to a future release. | User-preferred proposal — pending hospital/client sign-off | Hospital legal/compliance review confirming minimum-necessary PHI posture for Help Desk downloads. |
| **C-03** | **Dependent account permissions** | Use `patient_account_access` M:N permission table. Minors may be managed by an authorized parent/guardian. **Adult dependents do NOT automatically grant full access** to the primary account holder — adult access requires explicit **revocable, auditable authorization**. Permission transition rules when a minor reaches adulthood must be supported. | User-preferred proposal — pending hospital/client sign-off | **Pending hospital/legal review:** exact age-transition rules, verifiable consent process, adult authorization workflow (do not invent legal rules). |
| **C-04** | **Appointment overlap & buffer rules** | Independent DB-enforced constraints: (1) **Doctor overlap** includes buffer (`blocked_range = [slot_start, slot_end + buffer]`; e.g., 10:00–10:30 blocks Doctor A until 10:40). (2) **Patient overlap** blocks overlapping confirmed appointments per **actual `patient_id`** even across different doctors (dependents checked independently!). (3) **Different doctors** may consult different patients simultaneously — one doctor's buffer never blocks another doctor. (4) **Default buffer: 10 minutes** (Admin-configurable, preferred initial value). Enforced across **every DB write path**. | User-preferred proposal — pending hospital/client sign-off | Formal hospital approval of the 10-minute default buffer, slot-grid step rule (e.g., 15-min grid), and confirmation whether patient overlap uses `[slot_start, slot_end)` *(recommended)* vs. any travel buffer. |
| **C-05** | **Doctor schedule changes** | Approved doctors independently edit schedules validated against central hospital operating hours and existing `confirmed` appointments. **Conflicting schedule changes are BLOCKED** until affected appointments are resolved. Never silently invalidate `confirmed` bookings. | User-preferred proposal — pending hospital/client sign-off | Hospital **professional credential verification SOP** (optional proof uploads in Decision 11). |
| **C-06** | **Help Desk outbound email without tickets** | With `support_tickets` deferred (Decision 13), MVP links outbound Help Desk emails directly to `patient_id` / optional `appointment_id` in `notifications` and `audit_logs`, deferring `support_ticket_id`. | User-preferred proposal — pending hospital/client sign-off | Confirm interim MVP tracking for Help Desk follow-ups. |


---

## 6. Phase 6 Milestone 1 — Doctor Onboarding & Review Implementation Addendum

> Status: **`User-preferred proposal — pending hospital/client sign-off`** (implementation uses local Supabase only; no hospital credential-verification SOP is assumed approved).

- **Doctor application intake:** Prospective doctors submit profiles (`full_name`, `email`, `phone`, `department_id`, `specialty`, `qualifications`, `license_number`, `experience_years`, optional `bio`) via `public.submit_doctor_application(...)` with server-side validation, normalized email & registration number, duplicate checks (email + registration number), and DB-backed hashed rate limiting (`private.doctor_application_rate_limits`). **Aadhaar and PAN are NOT collected.**
- **Optional photo & proof uploads:** Deferred until Phase 11's private signed-URL document upload pipeline (`profile_photo_path` and `credential_proof_paths` remain nullable; no public upload bucket was introduced).
- **Approval vs. Provisioning separation:** Active **Admin only** reviews applications (`status`: `pending` / `under_review` / `approved` / `rejected`). Account provisioning is a separate trusted server-side step tracked via `provisioning_status` (`not_started` / `in_progress` / `provisioned` / `failed`), `provisioning_attempts`, `provisioning_error`, and `provisioned_at`.
- **Credential-verification SOP:** **Pending hospital approval.** Engineering does not invent verification criteria.
