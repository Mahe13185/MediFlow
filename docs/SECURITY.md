# MediFlow — Security & Compliance Architecture

MediFlow processes **sensitive personal and health data (PHI)**. Security is treated as a foundational architectural constraint across database, storage, API, frontend, email, and operations.

> **Disclaimer:** Regulatory references below (including India's DPDP Act, 2023) reflect engineering controls to support compliance. Final legal interpretation, privacy notices, retention schedules, and breach reporting obligations must be reviewed and signed off by the hospital's legal counsel and designated Data Protection / Grievance Officer.

---

## 1. Threat Model & Primary Mitigations

| Threat | Impact | Mitigation |
| --- | --- | --- |
| **Broken Object Level Authorization (IDOR)** — Patient A queries Patient B's appointments or documents | Critical PHI breach | RLS enabled + forced on all `public` tables; `auth.uid()` ownership checks; UUID PKs; Edge Function verification before signing storage URLs. |
| **Privilege Escalation** — User alters role via client payload, `PATCH /profiles`, or JWT `user_metadata` | Full compromise | Role stored in `profiles.role`; `user_metadata` never trusted; signup trigger forces `role = 'patient'`; **both** column-level `UPDATE` grants **and** `BEFORE UPDATE` trigger block self-updates to `role`/`is_active`/`email`/`email_verified_at` (`ADR-07`). |
| **Race-condition Double Booking** | Operational failure & patient harm | PostgreSQL `btree_gist` exclusion constraint + `SELECT ... FOR UPDATE` lock inside atomic booking RPC. |
| **Exposed Service-Role Key** | Total DB/Storage bypass | `SUPABASE_SERVICE_ROLE_KEY` restricted strictly to Edge Function secrets & CI backend; automated build check ensures zero references in `src/`. |
| **Unauthorized Document Access / Malware** | PHI leak or client compromise | Private bucket only; short-lived signed URLs (60–300 s); MIME + magic-byte + size checks (≤ 10 MB); safe filename sanitization; `Content-Disposition: attachment` for downloads. |
| **Email Header Injection / Spoofing / Abuse** | Phishing & domain harm | Server-side templates only; strict HTML escaping of dynamic fields; Resend domain verified with SPF/DKIM/DMARC; rate limiting on public & Help Desk email endpoints. |
| **Credential Stuffing / Brute Force / Scraping** | Account takeover | Supabase Auth rate limits; strong password policy; optional MFA (strongly recommended for `admin`, `doctor`, `receptionist`); Edge Function rate limiting on onboarding & lookup endpoints. |
| **Audit Tampering / Repudiation** | Compliance failure | Append-only `audit_logs` and `appointment_events` with `UPDATE`/`DELETE` revoked; actor ID, role, timestamp, and summary recorded server-side. |
| **PHI Leakage in Logs / Emails / Dev Fixtures** | Unintended disclosure | No diagnoses, medical PDFs, or sensitive identity numbers in email bodies, URLs, or debug logs; synthetic-only data in dev/staging/screenshots. |

---

## 2. Authentication & Session Security

- **Provider:** Supabase Auth (GoTrue).
- **Email Verification:** Required before patients can book appointments or upload documents *(proposed gate `AS-03`, pending client confirmation)*. Source of truth is **`auth.users.email_confirmed_at`** checked inside `SECURITY DEFINER` RPCs/Edge Functions; `profiles.email_verified_at` is a read-only server-maintained mirror.
- **Password Policy *(Proposed Default)*:** Minimum 10–12 characters, breached-password protection enabled (when available in Supabase Auth settings), no weak defaults.
- **MFA (TOTP):** **Strongly recommended / required for `admin`**, recommended for `doctor` and `receptionist` before go-live.
- **Session Handling:** Standard short-lived JWT access tokens + rotating refresh tokens. Immediate revocation effect via `profiles.is_active` check in RLS helpers.
- **Account Deactivation:** Deactivating a staff/doctor account sets `profiles.is_active = false` AND disables/bans the user in Supabase Auth via Admin API in an Edge Function.

---

## 3. Database Security Controls

- **RLS Everywhere:** Every table in `public` has RLS enabled (`DEFAULT DENY` when no policy matches).
- **Column-Level Privileges + Triggers (`ADR-07`):** Because PostgreSQL RLS restricts *rows* and not *columns*, revoke broad `UPDATE` on `profiles`, `patients`, and `doctors` and grant `UPDATE` strictly on mutable user-editable columns (backed by `BEFORE UPDATE` triggers rejecting unauthorized changes to protected fields like `role`, `is_active`, `email_verified_at`, `patient_code`, `doctor_code`, `status`, `accepts_bookings`).
- **PostgreSQL Views Security:** Standard views bypass underlying table RLS by default unless created with `WITH (security_invoker = true)`. Internal/staff views (e.g., `helpdesk_patient_summary_view`) **must** set `security_invoker = true`. Intentional public views (`public_doctors_view`, `public_departments_view`) expose only strictly whitelisted non-sensitive columns of active records and never expose underlying tables to `anon`.
- **Hardened `SECURITY DEFINER` RPC Checklist (`ADR-09`):**
  1. Place internal-only helper functions in a non-exposed **`private` schema** (excluded from PostgREST `db-schemas`).
  2. Always declare `SET search_path = '';` and **fully schema-qualify** every table, type, and function call (e.g., `public.appointments`, `private.current_user_role()`).
  3. Immediately execute `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated;` and `GRANT EXECUTE` strictly to minimum required role(s) (e.g., worker RPCs granted to `service_role` only).
  4. Validate `auth.uid() IS NOT NULL` (except intentionally public `get_available_slots`), `profiles.is_active = true`, role, and resource ownership inside the body — **never** accept caller-supplied `p_actor_id` / `p_actor_role`.
  5. Enforce parameter bounds (e.g., max 90-day date range on `get_available_slots` to prevent DoS CPU/memory exhaustion).
  6. Never concatenate untrusted strings into dynamic SQL (`EXECUTE`).
- **Cron & Vault Exposure:** `cron`, `net`, and `vault` schemas must never be exposed via PostgREST or granted to `anon`/`authenticated`.
- **No Raw SQL String Interpolation:** Strict parameterized queries everywhere.
- **Secrets Management:** Database cron secrets, Resend API keys, and webhook signing secrets stored in **Supabase Vault / Edge Function Secrets**, never in tables readable by clients or in Git. See [DEPLOYMENT_AND_ENVIRONMENTS.md](file:///Users/mahendra/AI/MediFlow/docs/DEPLOYMENT_AND_ENVIRONMENTS.md).

---

## 4. Document Storage Security

- **Bucket:** `patient-documents` — **Private (`public = false`)**, configurable defaults in `hospital_settings`: **`10 MB` max file size (`10485760` bytes)**, allowed MIME types **`['application/pdf','image/jpeg','image/png']`** (PDF/JPG/JPEG/PNG — `WebP` excluded from initial default). **No fixed document-count limit.**
- **Soft removal:** Patient document removal sets `removed_at` / `upload_status = 'archived'` and **never permanently deletes** stored objects or metadata.
- **Default-Deny `storage.objects` RLS (`ADR-06`):** Setting `public = false` alone does **not** block authenticated REST requests if permissive policies exist on `storage.objects`. MediFlow defines **zero** `SELECT`/`INSERT`/`UPDATE`/`DELETE` policies on `storage.objects` for `anon` or `authenticated`. Clients **cannot** call `/storage/v1/object/authenticated/patient-documents/...` directly.
- **Path Schema:** `patients/<patient_id>/<document_id>/<sanitized_filename>` (prevents path traversal and filename collisions).
- **Upload Flow:**
  1. Authenticated, authorized user requests upload via Edge Function (`request-document-upload`).
  2. Server validates role, relationship, MIME allowlist, extension match, and file size (≤ 10 MB).
  3. Server inserts `documents` row (`upload_status = 'pending'`) and returns a short-lived signed upload URL.
  4. Client uploads directly to Storage.
  5. Client calls `finalize-document-upload`; server verifies object exists, checks actual size + magic bytes / file header, computes SHA-256 checksum, marks `upload_status = 'verified'`, and writes an audit log. If magic bytes/size fail, the object is **immediately deleted/quarantined** and marked `rejected`.
  6. A periodic cleanup job purges orphaned `pending` uploads older than 24 hours.
- **Download / Preview Flow:**
  1. Client calls `get-document-download-url`.
  2. Server checks RBAC + doctor-patient relationship + `upload_status = 'verified'`.
  3. Server writes `document.signed_url_issued` to `audit_logs` *(never logging the signed URL itself)*.
  4. Server returns a short-lived signed URL (**60–120 s recommended**, max 300 s TTL — *proposed default `AS-14`*) with `Cache-Control: private, no-store` and `Referrer-Policy: no-referrer`. Downloads use `Content-Disposition: attachment` to mitigate active-content risk; signed URLs must never be emailed, cached, or logged because they act as bearer tokens until expiry.
- **Malware Scanning (Post-v1 / Hardening Option):** Optional async antivirus scanning hook (e.g., ClamAV worker) before setting `upload_status = 'verified'` if hospital compliance requires it.

---

## 5. Input Validation, Web & API Security

- **Dual Validation:** Zod schemas in React for immediate UX feedback + authoritative Zod validation in Edge Functions + PostgreSQL `CHECK` constraints in DB.
- **Security Headers** (configured at CDN host):
  - Strict `Content-Security-Policy` (allowlisting only app origin and Supabase project origin).
  - `Strict-Transport-Security` (HSTS).
  - `X-Content-Type-Options: nosniff`.
  - `X-Frame-Options: DENY` / `frame-ancestors 'none'`.
  - `Referrer-Policy: strict-origin-when-cross-origin`.
- **XSS Prevention:** React escaping by default; never use `dangerouslySetInnerHTML` for user or ticket content.
- **CORS:** Edge Functions restrict `Access-Control-Allow-Origin` to configured hospital app origins (no wildcard `*` in production).
- **Edge Function JWT Verification:** Only `dispatch-notifications` and `webhooks/resend` deploy with `--no-verify-jwt`. Both **fail closed** if their secret env var is empty/missing:
  - `dispatch-notifications`: `POST` only; validates `X-Cron-Secret` header (read from Supabase Vault by `pg_cron`) against `CRON_DISPATCH_SECRET` using SHA-256 + constant-time byte comparison (`timingSafeEqual`); returns minimal status with no PHI.
  - `webhooks/resend`: `POST` only; verifies raw request body HMAC signature headers (`svix-id`, `svix-timestamp`, `svix-signature` for Resend/Svix) **before** JSON parsing, rejects timestamps older than 5 minutes (replay protection), constant-time compares signatures, and deduplicates `svix-id` against `last_webhook_event_id`.
  - `submit-doctor-application` keeps gateway JWT verification **enabled** (public browsers authenticate with the project `anon` key JWT) alongside strict Zod validation, rate limiting, and optional bot/CAPTCHA protection (pending client decision).
  - All other Edge Functions require valid authenticated user JWTs and verify `profiles.is_active = true`.
- **Rate Limiting:** Applied on sensitive endpoints (auth, doctor onboarding submission, patient lookup, email sending, signed URL generation) using Edge Function rate limits / gateway controls.

---

## 6. Audit Logging

Logged events (non-exhaustive):
- `auth.role_changed`, `staff.invited`, `staff.deactivated`
- `doctor_application.submitted`, `doctor_application.approved`, `doctor_application.rejected`
- `doctor.created`, `doctor.deactivated`, `doctor.schedule_updated`, `doctor.unavailability_added`
- `appointment.booked`, `appointment.rescheduled`, `appointment.cancelled`, `appointment.reassignment_flagged`
- `document.upload_requested`, `document.verified`, `document.signed_url_issued`, `document.archived`
- `helpdesk.email_sent`, `helpdesk.patient_lookup` *(for sensitive lookups)*
- `patient.profile_updated_by_staff`

Audit log retention and access are restricted to `admin` (read-only). Both `audit_logs` and `appointment_events` enforce `REVOKE UPDATE, DELETE, TRUNCATE` plus a `BEFORE UPDATE OR DELETE` trigger raising an exception (`ADR-12`).

---

## 7. Backup, Recovery & Incident Readiness

- **Automated Backups:** Daily Supabase PostgreSQL backups + **Point-in-Time Recovery (PITR)** enabled on production before launch.
- **Storage Backup Strategy:** Confirm replication/export policy for `patient-documents` bucket (DB backups do not automatically archive Storage binary blobs — implement scheduled encrypted backup copy to secondary object storage before production).
- **Restore Drills:** Quarterly staging restore verification documenting actual RPO/RTO.
- **Incident Response:** Runbook for credential rotation, revoking compromised sessions, suspending accounts, preserving audit logs, and notifying stakeholders per legal obligations.

---

## 8. Indian Data Protection Alignment (DPDP Act, 2023)

Engineering controls designed to support compliance (pending hospital legal counsel review):

| Principle | MediFlow Support |
| --- | --- |
| **Data Residency & Latency** | Recommend hosting Supabase project in `ap-south-1` (Mumbai, India). |
| **Notice & Consent** | Record `consent_version` and `consented_at` on `patients` during registration; display clear privacy notice before collecting personal data. |
| **Purpose Limitation & Minimization** | Collect only approved patient identity fields; omit Aadhaar/government IDs unless justified; minimize PHI in emails and audit logs. |
| **Security Safeguards** | Encryption in transit (TLS 1.2+), encryption at rest (managed AES-256), RLS, private storage, signed URLs, MFA for staff, audit logs. |
| **Data Principal Rights** | Support profile access/correction requests and structured deletion/anonymization requests (balanced against statutory medical record retention laws). |
| **Grievance Redressal** | Surface hospital Grievance Officer contact details in Privacy Policy and Support flows (identity pending client input). |
| **Breach Readiness** | Audit logs, delivery logs, and incident runbook enable timely forensic review and regulatory/principal notification. |
| **Children's / Dependent Data** | Family/dependent accounts proposed in Decision 3; DPDP verifiable guardian consent and adult-dependent boundaries require legal sign-off before Phase 5. |

### Additional Security Notes From Round 1 Proposals (`CLIENT_DECISION_REGISTER.md`)

- **Help Desk Document Access (`C-02` — Decision 12 proposal):** Help Desk staff may view and download patient-uploaded medical documents under **authenticated role-based authorization**. **No security controls are weakened:** documents remain in the private bucket (`public = false`) with default-deny `storage.objects` RLS, Edge Function RBAC verification, and short-lived signed URLs (60–120 s). **Initial-release audit logging MUST record `staff_id` (`actor_id`), `patient_id`, `document_id`, `action`, and `timestamp` (`created_at`).** **Mandatory access-reason prompts are deferred to a future release.** Hospital legal/compliance review of minimum-necessary PHI posture remains pending.
- **Dependent Access Boundaries (`C-03` — Decision 3 proposal):** Minors may be managed by an authorized parent/guardian; **adult dependents do NOT automatically grant full access** to the primary account holder and require explicit, revocable, auditable authorization. Permission-transition rules when a minor reaches adulthood must be supported without inventing legal age/consent rules (pending hospital/legal review).
- **Optional Doctor Proof Uploads (Decision 11):** Any optional registration/qualification proof uploads submitted during doctor onboarding **must** be stored in a **private** bucket (never public), validated for MIME/magic bytes/size, and audited on Admin access.
- **No Auto-Deletion on Deactivation & Retention Governance (Decision 15):** Account deactivation (`is_active = false`) revokes access immediately and **never** deletes medical records, appointments, documents, or audit logs. Retention durations remain pending hospital management and legal review.
- **Aadhaar / PAN & ABHA / ABDM (Decisions 1 & 16):** Not collected or modeled by default.
- **Public Doctor Registration Number:** `license_number` is **hidden** from `public_doctors_view` until the hospital confirms its public disclosure policy.
- **Guardian Adulthood Transition:** Guardian access is designed for **automatic revocation** at the legally applicable adulthood transition (`patient_account_access.adulthood_transition_date` hook). No legal age or consent wording is hardcoded until hospital legal counsel confirms it.
- **Reactivation Controls:** Patient reactivation requires authorized Help Desk/Admin after identity verification; doctor reactivation requires Admin review of existing profile and credentials.


---

## Phase 6 Milestone 1 — Doctor Onboarding Security Controls

- **Hardened `SECURITY DEFINER` RPCs:** Every new onboarding/review/provisioning function specifies `SET search_path = ''`, fully schema-qualified references, and explicit `REVOKE ALL` / `GRANT EXECUTE`.
- **Zero Privilege Escalation:** `begin_doctor_provisioning`, `complete_doctor_provisioning`, `fail_doctor_provisioning`, and `find_auth_user_id_by_email` are granted to `service_role` **only** — no browser token can self-promote to `doctor`.
- **Non-Enumerating Intake:** `submit_doctor_application` returns generic conflict messages for duplicate emails or registration numbers and never exposes existing applicants' details. Rate-limit rows store SHA-256 hashed emails in the unexposed `private` schema.
- **Trusted Edge Function (`provision-doctor`):** Keeps `verify_jwt = true`, verifies caller JWT and active `admin` profile server-side, uses `inviteUserByEmail` (never hardcodes passwords), keeps `SUPABASE_SERVICE_ROLE_KEY` exclusively server-side, and marks `provisioning_status = 'failed'` safely for retries.
- **Audit Hygiene:** `doctor_application.submitted`, `doctor_application.approved`, `doctor_application.rejected`, `doctor_application.provisioned`, and `doctor_application.provisioning_failed` log IDs/decisions/department references without raw email, phone, or license PII in metadata.
- **Remaining Pre-Production Hardening:** Edge IP-based rate limiting and CAPTCHA (Turnstile/hCaptcha) on public doctor application submissions; Phase 11 signed-URL upload pipeline for optional proof files; formal hospital credential-verification SOP.

---

## Phase 8 — Notification & Webhook Security Controls

- **Zero Gateway Trust on `--no-verify-jwt` Endpoints:** `dispatch-notifications` enforces constant-time SHA-256 verification of `X-Cron-Secret` (or verified active `admin` JWT); `resend-webhook` verifies raw-body Svix HMAC-SHA256 (`svix-id`, `svix-timestamp`, `svix-signature`, `±300s` replay window) before JSON parsing. Both fail closed (`503`/`401`) if secrets are missing or invalid.
- **Server-Only Secrets:** `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, and `CRON_DISPATCH_SECRET` never enter `VITE_*` variables, frontend bundles, migrations, or logs. `RESEND_API_URL` override is restricted to loopback hosts for automated tests only.
- **Hardened Notification RPCs:** `claim_pending_notifications`, `recheck_notification_before_send`, `mark_notification_sent`, `mark_notification_failed`, and `apply_notification_webhook_event` are `SECURITY DEFINER` with `SET search_path = ''`, granted to `service_role` only. `public.notification_webhook_events` enforces `FORCE RLS` (Admin read-only, `service_role` write).
- **PHI Minimization & XSS Protection:** Every email template HTML-escapes interpolated values, omits diagnoses/prescriptions/reports/`reason_for_visit`, and keeps patient names and internal patient IDs out of subject lines.
- **Remaining Pre-Production Requirement:** Production Resend sending domain (SPF/DKIM/DMARC), production Vault secret injection, and confirmation of hospital email sender/branding policy.

---

## Phase 10 — Admin & Help Desk Security Controls

- **Strict Staff vs Admin Separation:** `get_admin_dashboard_stats`, `list_audit_logs_admin`, `get_hospital_settings_admin`, `update_hospital_settings_admin`, `list_notifications_for_admin`, `get_notification_summary_admin`, and `retry_notification_admin` enforce `COALESCE(private.is_admin(), false)` in PostgreSQL — Help Desk (`receptionist`) receives `42501`.
- **Walk-In Patient Guardrails:** `register_walkin_patient` creates NO auth credentials or weaker login path, requires a valid mobile number, disables email notifications when email is `NULL`, enforces advisory-locked duplicate detection (normalized digits + case-insensitive name/DOB or email), and preserves DB-generated `MF-YYYY-000001` IDs.
- **Audit Integrity & Lookup Logging:** `search_patients_for_staff` escapes `ILIKE` wildcards and writes `helpdesk.patient_lookup` metadata (`query_length`, `match_count` only — zero raw PII). `list_audit_logs_admin` is strictly read-only with no update/delete API.
- **Validated Settings:** `update_hospital_settings_admin` validates all numeric/day/time constraints server-side and writes `hospital_settings.updated` to `public.audit_logs`.

---

## Phase 11 — Secure Document Management & Known Security Limitations

- **Private Storage + Zero Direct `storage.objects` Policies:** Bucket `patient-documents` stays `public = false` with default-deny `storage.objects`. All uploads and downloads route through JWT-verified Edge Functions (`document-upload`, `get-document-download-url`).
- **Magic-Byte & Size Validation:** Server validates binary headers (`%PDF-`, JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`), declared-vs-detected MIME match, SHA-256 checksum, and configurable 10 MB limit **before** writing to Storage. On finalization error, orphaned Storage blobs are deleted immediately.
- **Role Boundaries:** Patients see/hide only their own verified documents (soft-hide preserves files). Doctors strictly enforce `hospital_settings.doctor_post_consult_access_days` (denied when `NULL`). Help Desk accesses patient-uploaded documents only (`C-02`, audited; reason prompt deferred). Admin receives metadata-only oversight and is denied raw downloads by default.
- **Server-Generated Paths:** Storage paths are strictly generated in PostgreSQL (`patients/<patient_id>/<doc_id>/<uuid>.<ext>`); client-supplied paths are never accepted.
- **IMPORTANT LIMITATION — Malware Scanning:** MIME and magic-byte validation confirm file header format only and **do NOT constitute malware, virus, or active-content scanning** (e.g., malicious PDF scripts). Evaluate dedicated asynchronous malware scanning prior to production go-live.
- **IMPORTANT LIMITATION — Signed URLs Are Bearer Credentials:** Issued signed URLs use a minimal **60-second TTL** and are never logged or stored in PostgreSQL/audit logs, but any already-issued signed URL remains usable until expiry even if the user's account is revoked mid-window.
