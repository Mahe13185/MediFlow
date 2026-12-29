# MediFlow — Final Security Audit Report (Phase 12)

> **Scope:** Local codebase and local Supabase PostgreSQL stack (`000001`–`000017`, synthetic data only).
> **Disclaimer:** This audit does **not** certify production readiness, DPDP Act compliance, or WCAG 2.1 AA certification. External penetration testing, legal review, and hospital sign-off remain required before handling real patient data.

---

## 1. Automated Posture Summary

| Control Area | Result | Evidence |
| --- | --- | --- |
| `SECURITY DEFINER` `search_path` | **PASS (80 / 80, 0 violations)** | Live `pg_proc` audit |
| `anon` RPC executability | **PASS (2 intentional only)** | `get_available_slots`, `submit_doctor_application` |
| `public` table RLS & `FORCE RLS` | **PASS (18 / 18 tables)** | Live `pg_class` audit |
| `storage.objects` direct access | **PASS (0 policies — default-deny)** | Live `pg_policy` + HTTP `D4` test |
| Production npm vulnerabilities | **PASS (0)** | `npm audit --omit=dev` |
| Dev-only npm vulnerabilities | **5 advisories** | `vitest@3.2.7` / `jsdom@26.1.0` (see §3) |
| Frontend bundle secret scan | **CLEAN** | `dist/assets/*.js` |
| Public source map URLs | **CLEAN** | `sourcemap: 'hidden'`, no `sourceMappingURL` |
| Unsafe HTML / `eval` patterns | **CLEAN (0 hits)** | Static grep of `src/` and `index.html` |

---

## 2. Findings & Severity Register

### Critical
- *None open in current local codebase.*
- *(Historical — resolved before Phase 12):* SQL three-valued logic (`NOT (false OR NULL)`) auth bypasses fixed forward-only in migrations `000013` and `000014`.

### High *(Open Pre-Production / External Requirements)*
1. **H-01 — No Malware / Active-Content Scanning on Uploaded Documents**
   - Magic-byte checks verify file header format only (`%PDF-`, JPEG, PNG). They do **not** detect malware or embedded malicious PDF JavaScript.
   - *Remediation:* Evaluate and integrate asynchronous malware scanning (e.g., ClamAV worker or managed cloud scanner) before accepting real patient uploads.
2. **H-02 — Staff MFA (TOTP) Not Yet Enforced in Production Policy**
   - Supabase Auth supports MFA, but Admin and Help Desk MFA enrollment/enforcement policy is not yet activated in a staging/production project.
   - *Remediation:* Require MFA enrollment for all `admin` and `receptionist` accounts prior to go-live.
3. **H-03 — Legal & DPDP Governance Inputs Pending**
   - Privacy notice wording, consent version/wording, retention durations, Grievance Officer contact details, minor-to-adult transition rules (`C-03`), and formal hospital sign-off on all 49 decisions remain pending.

### Medium *(Fixed in Phase 12 + Remaining Infrastructure Items)*
1. **M-01 — Wildcard CORS in Edge Functions *(FIXED in Phase 12)***
   - Replaced `Access-Control-Allow-Origin: *` across `provision-doctor`, `document-upload`, `get-document-download-url`, and `dispatch-notifications` with explicit origin allowlisting via `supabase/functions/_shared/cors.ts` (`SITE_URL` + optional `ALLOWED_ORIGINS` + local dev origins).
2. **M-02 — Missing Baseline HTTP Security Headers *(PARTIALLY FIXED; CDN Config Pending)***
   - Added `<meta name="referrer" content="strict-origin-when-cross-origin" />` to `index.html`. Full HTTP `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: DENY`, and `X-Content-Type-Options: nosniff` must be configured at the hosting/CDN edge (see `DEPLOYMENT_RUNBOOK.md`).
3. **M-03 — Edge IP Rate Limiting & CAPTCHA Not Configured**
   - `submit_doctor_application` has DB-backed hashed-email rate limiting, and Auth uses Supabase defaults, but CDN/WAF IP-level rate limiting and Turnstile/hCaptcha remain unconfigured.
4. **M-04 — Off-Project Encrypted Storage Backups Not Operational**
   - Local PostgreSQL dump/restore drill succeeded (see `BACKUP_AND_RESTORE.md`), but production PITR and automated off-project encrypted Storage blob replication are not yet provisioned.
5. **M-05 — Signed URLs Are Bearer Credentials**
   - Download URLs expire in 60 seconds and are never logged, but an already-issued URL remains usable until expiry even if the account is deactivated mid-window.

### Low
1. **L-01 — Dev-Only `npm audit` Advisories (5 total)**
   - `@vitest/mocker` (moderate), `parse5` via `jsdom` (high, ×2), `tinypool` via `vitest` (critical, ×2). **Zero** production dependency vulnerabilities. Breaking upgrades (`vitest@4.1.12`, `jsdom@29.1.1`) are deferred to a dedicated tooling upgrade PR; do **not** run `npm audit fix --force`.
2. **L-02 — Stale `"Phase 2"` UI Copy *(FIXED in Phase 12)***
   - Cleaned up `public-home-page.tsx`, `public-layout.tsx`, `not-found-page.tsx`, and `phase-notice.tsx` default title.
3. **L-03 — External Error Monitoring Not Wired**
   - `ErrorBoundary` catches runtime failures cleanly; Sentry or equivalent privacy-safe telemetry (with PHI scrubbing) should be connected in staging/production.
