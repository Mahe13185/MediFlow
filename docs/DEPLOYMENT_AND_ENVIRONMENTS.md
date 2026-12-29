# MediFlow — Deployment & Environment Strategy

> **Status:** Proposed Operational Strategy — Provisioning and CI/CD setup begin after Phase 1 approval and GitHub repository creation.
> **Region Recommendation:** `ap-south-1` (Mumbai, India) for staging and production — *pending client confirmation of hosting region and data residency requirements.*

---

## 1. Environment Matrix

MediFlow separates development, validation, and live hospital operations into **four distinct environments**. Credentials, databases, storage buckets, and email keys are strictly isolated across every environment.

| Aspect | Local Development | Supabase Dev Project | Staging / UAT | Production |
| --- | --- | --- | --- | --- |
| **Purpose** | Feature coding, migrations, unit/RLS/concurrency tests | Shared integration testing, Edge Function debugging, team previews | Client UAT, QA, E2E Playwright, restore drills, security checks | Live hospital operations |
| **Frontend** | Local Vite dev server (`localhost`) | Preview deployment / local | Staging CDN URL (protected / restricted) | Custom hospital domain (`https://...`) |
| **Backend / DB** | Supabase CLI Docker stack (local Postgres/Auth/Storage) | Managed Supabase project (`mediflow-dev`) | Managed Supabase project (`mediflow-staging`) | Managed Supabase project (`mediflow-prod`, Pro+ plan) |
| **Region** | Developer machine | `ap-south-1` recommended | `ap-south-1` recommended | `ap-south-1` recommended |
| **Data Policy** | **Synthetic seed only** | **Synthetic data only** | **Synthetic data only** | **Real PHI** |
| **Email (Resend)** | Local Mailpit / Inbucket (captured locally, never sent) | Sandbox / allowlisted internal test addresses only | Verified test domain / restricted allowlist | Verified hospital domain (`SPF`/`DKIM`/`DMARC`) |
| **Backups / PITR** | Disposable (`supabase db reset`) | Default minimal backups | Daily backups (used for restore drills) | **Daily backups + PITR + Storage archive** |
| **MFA Enforcement** | Optional for dev convenience | Recommended for admin tests | **Enabled & tested** | **Required for `admin`; recommended for staff/doctors** |
| **Access** | Individual developer | Engineering team | Engineering + Client QA/UAT testers | Named ops admins (least privilege, audited) |

> **Golden Rule:** Real patient data (PHI) must **never** be copied into Local, Dev, or Staging environments, test fixtures, bug tickets, or screenshots.

---

## 2. Secrets Management

| Secret Category | Where It Lives | Allowed Consumers |
| --- | --- | --- |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Frontend env (`.env.local` / CDN project env) | Browser SPA *(public by design; protected by RLS)* |
| `SUPABASE_SERVICE_ROLE_KEY` | **Supabase Edge Function secrets & secure CI only** | Edge Functions, server migration/ops scripts. **NEVER in `VITE_*` or frontend bundles.** |
| `RESEND_API_KEY` | Supabase Edge Function secrets (per env) | `dispatch-notifications`, Auth SMTP config |
| `RESEND_WEBHOOK_SECRET` | Supabase Edge Function secrets (per env) | `webhooks/resend` HMAC verification |
| `CRON_DISPATCH_SECRET` | **Supabase Vault** + Edge Function secrets | `pg_cron` → `pg_net` caller & `dispatch-notifications` |
| Database passwords / direct connection strings | Team password manager + CI encrypted secrets | Migrations & break-glass DBA access |
| `ALLOWED_ORIGINS` | Edge Function env (per env) | Strict CORS allowlist (no `*` in Staging/Prod) |

### Controls
- Only `.env.example` and `supabase/.env.example` (containing empty/placeholder keys) may be committed to Git. `.gitignore` excludes all real `.env*` files.
- **Automated build check (CI):** Fail builds if `SERVICE_ROLE`, `service_role`, or `RESEND_API_KEY` appears in `src/` or compiled `dist/` assets.
- **Key Rotation:** Separate keys per environment; rotate immediately upon staff offboarding or suspected exposure; schedule annual proactive rotation of `CRON_DISPATCH_SECRET` and API keys.
- **GitHub Secret Scanning:** Enable secret scanning + push protection once the GitHub repository is connected.

---

## 3. Database Migration Strategy

PostgreSQL schema is governed strictly as code via **Supabase CLI migrations** (`supabase/migrations/`).

### Rules
1. **Single source of truth:** All tables, constraints, exclusion indexes, RLS policies, grants, triggers, views, RPCs, extensions, and cron definitions live in timestamped SQL files under `supabase/migrations/`.
2. **No manual dashboard DDL:** Ad-hoc table/policy edits in the Supabase Studio UI on Dev, Staging, or Production are prohibited (prevents drift).
3. **Forward-only in shared environments:** Never edit or rewrite a migration already applied to Staging or Production. Fix issues with a new forward migration.
4. **Expand-and-contract for breaking changes:** Rename/remove columns in two releases (add new → dual-read/migrate → remove old) so zero-downtime rollouts remain safe.
5. **Deterministic seed separation:** `supabase/seed.sql` contains synthetic demo records only and runs exclusively in Local / Dev / Staging — **never** in Production.
6. **Type generation:** Regenerate TypeScript types (`supabase gen types typescript`) whenever migrations change and verify `tsc --noEmit` passes.

### Promotion Pipeline (Planned Once GitHub Is Connected)

```mermaid
flowchart LR
    LOC["Local Dev\n(supabase db reset + RLS/concurrency tests)"] --> PR["Pull Request\n(CI: lint, typecheck, unit, migration check)"]
    PR --> DEV["Supabase Dev\n(auto-apply migrations + smoke test)"]
    DEV --> STG["Staging / UAT\n(migrations + E2E Playwright + client sign-off)"]
    STG -->|"Manual Approval + Pre-Deploy Backup Check"| PROD["Production\n(migrations + Edge Fn deploy + frontend deploy)"]
```

### Edge Function & Frontend Compatibility
- Deploy **additive DB migrations first** → **Edge Functions** → **Frontend SPA** to avoid breaking active clients mid-deploy.
- Configure `--no-verify-jwt` **only** on `dispatch-notifications` (protected by Vault secret) and `webhooks/resend` (protected by Resend HMAC signature). All other Edge Functions enforce JWT verification.

---

## 4. Backup, Recovery & Disaster Readiness

### PostgreSQL Database
- **Production:** Daily automated Supabase backups + **Point-in-Time Recovery (PITR)** enabled before launch (recommended plan tier: Pro + PITR add-on).
- **Pre-migration safety:** Verify latest backup/PITR health before running any risky production data migration.
- **Logical exports:** Do **not** store unencrypted `.sql` dumps on developer laptops (blocked in `.gitignore`).

### Private Storage (`patient-documents`)
- **Critical Gap Awareness:** Managed PostgreSQL backups and PITR **do NOT back up binary objects stored in Supabase Storage**.
- **Required Pre-Launch Action:** Implement a scheduled, encrypted off-project backup/replication job copying `patient-documents` blobs to secondary private object storage (e.g., S3 `ap-south-1` with versioning + AES-256 KMS encryption + lifecycle rules aligned with hospital retention policy).

### Recovery Objectives *(Proposed Targets — Pending Client SLA Sign-Off)*

| Metric | Target | Notes |
| --- | --- | --- |
| **RPO (Data Loss)** | ≤ 5 minutes (DB with PITR) / ≤ 24 hours (Storage sync) | Confirm stricter Storage sync cadence if clinically required. |
| **RTO (Downtime)** | ≤ 2 hours (DB restore + smoke verification) | Validated via periodic staging drills. |

### Restore Drills & Rollback
- **Quarterly restore drill:** Restore a synthetic backup / PITR snapshot into an isolated staging project, verify row counts, RLS, exclusion constraints, and Storage checksums, and document actual elapsed time.
- **Rollback strategy:**
  - *Frontend:* Instant rollback to previous immutable CDN deployment.
  - *Edge Functions:* Redeploy previous tagged commit.
  - *Database:* Prefer forward fix-forward migration; reserve PITR restore for catastrophic data corruption (avoid data loss of intervening bookings).

---

## 5. Observability & Operational Alerts (Pre-Launch Checklist)

- Structured JSON logs in Edge Functions (correlation IDs, **no PHI**, **no signed URLs**).
- Alerting on:
  - `notifications` rows stuck in `failed` or stale `pending` (> 15 min past `scheduled_for`).
  - Resend webhook bounce/complaint spikes.
  - Elevated Edge Function `5xx` or `429` error rates.
  - `pg_cron` job failures.
  - Auth anomalies or unexpected RLS/permission errors.
- Separate log-drain destination recommended for Production retention compliance (confirm retention period under Q15).
