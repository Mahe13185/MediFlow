# MediFlow — Deployment & Environment Runbook

> **CRITICAL:** Do not deploy to production until every blocker in [PRODUCTION_READINESS_CHECKLIST.md](file:///Users/mahendra/AI/MediFlow/docs/PRODUCTION_READINESS_CHECKLIST.md) is resolved and signed off by hospital management and legal counsel.

---

## 1. Environment Separation

| Environment | Purpose | Data Allowed | Supabase Project |
| --- | --- | --- | --- |
| **Local** | Daily engineering & automated tests | Synthetic only | Local Docker (`127.0.0.1:54321/54322`) |
| **Staging** | UAT, Edge Function tests, restore drills | Synthetic only | Dedicated `mediflow-staging` (`ap-south-1` recommended) |
| **Production** | Live hospital operations | Real patient data *(only after sign-off)* | Dedicated `mediflow-prod` (`ap-south-1` recommended) |

Never share API keys, service-role keys, Resend keys, or database URLs between environments.

---

## 2. Environment Variables & Secrets Matrix

### Browser-Safe Frontend (`VITE_*` — bundled publicly)
- `VITE_APP_NAME=MediFlow`
- `VITE_APP_ENV=staging` | `production`
- `VITE_HOSPITAL_TIMEZONE=Asia/Kolkata`
- `VITE_SUPABASE_URL=https://<project-ref>.supabase.co`
- `VITE_SUPABASE_ANON_KEY=<anon-key>`

### Server-Only Edge Function Secrets (`supabase secrets set ...`)
- `SITE_URL=https://<app-domain>`
- `ALLOWED_ORIGINS=https://<app-domain>`
- `RESEND_API_KEY=<resend-key>`
- `RESEND_FROM_EMAIL=MediFlow Hospital <notifications@<verified-domain>>`
- `RESEND_WEBHOOK_SECRET=whsec_...`
- `CRON_DISPATCH_SECRET=<32+ byte random secret>`
- `APP_ENV=staging` | `production`
- **Do NOT set `RESEND_API_URL` in staging or production.**

### Supabase Vault Secrets (for `pg_cron` → `pg_net`)
- `mediflow_dispatch_url` = `https://<project-ref>.supabase.co/functions/v1/dispatch-notifications`
- `mediflow_cron_dispatch_secret` = exact match of `CRON_DISPATCH_SECRET`

---

## 3. Deployment Sequence (Staging First, Then Production)

1. **Apply DB Migrations:** `supabase link --project-ref <ref>` → `supabase db push` (never edit production schema manually in Dashboard).
2. **Verify Storage Bucket:** Confirm `patient-documents` is `public = false`, `10 MiB` limit, allowed MIMEs `{application/pdf, image/jpeg, image/png}`, and `0` `storage.objects` policies.
3. **Configure Secrets & Vault:** Set Edge Function secrets above and insert Vault secrets.
4. **Deploy Edge Functions:**
   - Gateway JWT **enabled**: `provision-doctor`, `document-upload`, `get-document-download-url`
   - Gateway JWT **disabled** (custom secret/HMAC verified in code): `dispatch-notifications`, `resend-webhook`
5. **Configure Resend Production Domain:** Verify DNS **SPF**, **DKIM**, and **DMARC** records; register webhook endpoint pointing to `/functions/v1/resend-webhook` with `RESEND_WEBHOOK_SECRET`.
6. **Deploy Frontend (HTTPS):** Build with `npm run build` (keep `sourcemap: 'hidden'`, do **not** publish `.map` files). Configure hosting/CDN HTTP security headers:
   - `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`
   - `X-Content-Type-Options: nosniff`
   - `X-Frame-Options: DENY`
   - `Referrer-Policy: strict-origin-when-cross-origin`
   - `Content-Security-Policy`: allow only app origin, Supabase HTTPS origin, and Google Fonts (if retained) — forbid `unsafe-eval`.
7. **Smoke Verification:** Verify login, MFA challenge (staff), public directory (no `license_number`), booking/cancel email delivery, webhook update, document upload/download, and `audit_logs` entry.

---

## 4. Rollback Procedures

- **Frontend:** Immediately promote previous immutable build artifact at hosting/CDN.
- **Edge Functions:** Redeploy prior tagged version of the affected function.
- **Database:** Prefer **forward-only compensating migrations** (never destructively roll back tables containing live patient records). If a catastrophic migration occurs during maintenance window, restore from pre-migration snapshot/PITR per `BACKUP_AND_RESTORE.md`.
- **Notifications:** If email dispatch misbehaves, clear/pause `mediflow_dispatch_notifications` in `cron.job` (`SELECT cron.unschedule('mediflow_dispatch_notifications')`) — bookings continue committing safely into the outbox!

---

## 5. Phase 13 — Staging Prerequisite Status & Exact Commands

### Current Local Inspection Findings
- **Linked remote Supabase project:** **None** (`supabase/.temp/project-ref` absent).
- **Supabase CLI version:** `3.8.0` (installed locally via `npx`).
- **Hosting config & CLI:** No `vercel.json` / `netlify.toml` present; no hosting CLI installed.
- **Git working tree:** Phases 6–12 changes are uncommitted on local `main` — commit/tag a clean release snapshot before deploying to staging.
- **Local stack ready:** 17 migrations (`000001`–`000017`), 5 Edge Functions (`provision-doctor`, `dispatch-notifications`, `resend-webhook`, `document-upload`, `get-document-download-url`), private `patient-documents` bucket (`10 MiB`), and `mediflow_dispatch_notifications` cron hook.

### Exact Staging Deployment Commands *(Do NOT execute until staging project is created & approved)*
```bash
# 1. Authenticate & link dedicated staging project (NOT production!)
npx supabase login
npx supabase link --project-ref <STAGING_PROJECT_REF>

# 2. Push migrations 000001–000017
npx supabase db push

# 3. Set Edge Function secrets (staging-only values; never reuse prod!)
npx supabase secrets set \
  SITE_URL="https://<staging-app-domain>" \
  ALLOWED_ORIGINS="https://<staging-app-domain>" \
  RESEND_API_KEY="<STAGING_RESEND_KEY>" \
  RESEND_FROM_EMAIL="MediFlow Staging <notifications@<staging-verified-domain>>" \
  RESEND_WEBHOOK_SECRET="whsec_<STAGING_WEBHOOK_SECRET>" \
  CRON_DISPATCH_SECRET="<STAGING_32BYTE_RANDOM_SECRET>" \
  APP_ENV="staging"

# 4. Deploy all 5 Edge Functions
npx supabase functions deploy provision-doctor
npx supabase functions deploy document-upload
npx supabase functions deploy get-document-download-url
npx supabase functions deploy dispatch-notifications --no-verify-jwt
npx supabase functions deploy resend-webhook --no-verify-jwt

# 5. Insert staging Vault secrets via SQL Editor (replace placeholders securely)
# SELECT vault.create_secret('https://<STAGING_PROJECT_REF>.supabase.co/functions/v1/dispatch-notifications', 'mediflow_dispatch_url');
# SELECT vault.create_secret('<STAGING_CRON_DISPATCH_SECRET>', 'mediflow_cron_dispatch_secret');
```
