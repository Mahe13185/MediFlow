# MediFlow — Security & Compliance Architecture

MediFlow processes **sensitive personal and health data (PHI)**. Security is treated as a foundational architectural constraint across database, storage, API, frontend, email, and operations.

> **Disclaimer:** Regulatory references below (including India's DPDP Act, 2023) reflect engineering controls to support compliance. Final legal interpretation, privacy notices, retention schedules, and breach reporting obligations must be reviewed and signed off by the hospital's legal counsel and designated Data Protection / Grievance Officer.

---

## 1. Threat Model & Primary Mitigations

| Threat | Impact | Mitigation |
| --- | --- | --- |
| **Broken Object Level Authorization (IDOR)** — Patient A queries Patient B's appointments or documents | Critical PHI breach | RLS enabled + forced on all `public` tables; `auth.uid()` ownership checks; UUID PKs; Edge Function verification before signing storage URLs. |
| **Privilege Escalation** — User alters role via client payload or JWT `user_metadata` | Full compromise | Role stored in `profiles.role`; `user_metadata` never trusted; column/trigger protection blocks self-updates to `role`/`is_active`/`email_verified_at`. |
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
- **Email Verification:** Required before patients can book appointments or upload documents (enforced server-side inside RPCs/Edge Functions by checking `email_verified_at` / `auth.users.email_confirmed_at`).
- **Password Policy:** Minimum 10–12 characters, breached-password protection enabled (when available in Supabase Auth settings), no weak defaults.
- **MFA (TOTP):** **Strongly recommended / required for `admin`**, recommended for `doctor` and `receptionist` before go-live.
- **Session Handling:** Standard short-lived JWT access tokens + rotating refresh tokens. Immediate revocation effect via `profiles.is_active` check in RLS helpers.
- **Account Deactivation:** Deactivating a staff/doctor account sets `profiles.is_active = false` AND disables/bans the user in Supabase Auth via Admin API in an Edge Function.

---

## 3. Database Security Controls

- **RLS Everywhere:** Every table in `public` has RLS enabled (`DEFAULT DENY` when no policy matches).
- **Least Privilege on RPCs:**
  - `SECURITY DEFINER` functions always declare `SET search_path = public, private, pg_temp;` to prevent search-path hijacking.
  - Explicit `REVOKE EXECUTE ... FROM PUBLIC, anon;` followed by targeted `GRANT EXECUTE` only to required roles.
  - Every RPC validates caller identity (`auth.uid()`), `profiles.is_active`, role, and resource ownership internally.
- **No Raw SQL String Interpolation:** Strict parameterized queries everywhere.
- **Secrets Management:** Database cron secrets, Resend API keys, and webhook signing secrets stored in **Supabase Vault / Edge Function Secrets**, never in tables readable by clients or in Git.

---

## 4. Document Storage Security

- **Bucket:** `patient-documents` — **Private (`public = false`)**.
- **Path Schema:** `patients/<patient_id>/<document_id>/<sanitized_filename>` (prevents path traversal and filename collisions).
- **Upload Flow:**
  1. Authenticated, authorized user requests upload via Edge Function (`request-document-upload`).
  2. Server validates role, relationship, MIME allowlist (`application/pdf`, `image/jpeg`, `image/png`, `image/webp`), extension match, and file size (≤ 10 MB).
  3. Server inserts `documents` row (`upload_status = 'pending'`) and returns a short-lived signed upload URL.
  4. Client uploads directly to Storage.
  5. Client calls `finalize-document-upload`; server verifies object exists, checks actual size + magic bytes / file header, computes SHA-256 checksum, marks `upload_status = 'verified'`, and writes an audit log.
- **Download / Preview Flow:**
  1. Client calls `get-document-download-url`.
  2. Server checks RBAC + doctor-patient relationship + `upload_status = 'verified'`.
  3. Server writes `document.signed_url_issued` to `audit_logs`.
  4. Server returns a signed URL valid for **60–300 seconds**.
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

Audit log retention and access are restricted to `admin` (read-only).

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
| **Children's Data** | Dependent/minor account consent rules deferred until Q3 (family profiles) is confirmed. |
