# MediFlow — Backup and Restore Procedures

> **Status:** Local synthetic PostgreSQL dump/restore procedure tested (see Phase 12 report). **Production automated backups, PITR, and off-project encrypted Storage replication are NOT yet operational.**

---

## 1. Proposed Recovery Objectives *(Pending Hospital Approval)*

| Data Tier | Proposed RPO | Proposed RTO | Notes |
| --- | --- | --- | --- |
| PostgreSQL Database | **≤ 15 minutes** (PITR) | **≤ 2 hours** | Requires Supabase Pro/Enterprise PITR in `ap-south-1` |
| Private Storage (`patient-documents`) | **≤ 24 hours** | **≤ 4 hours** | DB backups do **not** include Storage binary blobs |
| Secrets & Vault Configuration | **0 loss** (managed KMS) | **≤ 1 hour** | Encrypted password manager / secrets vault escrow |

---

## 2. Database Backup & Restore Procedure

### Production / Staging Backup Strategy
1. Enable daily automated backups + **Point-in-Time Recovery (PITR)** on Supabase.
2. Perform a weekly encrypted `pg_dump` export to separate hospital-owned encrypted object storage (restrict access via IAM + retention lock).

### Local / Drill Dump Command (Synthetic Data Only)
> **Important finding from Phase 12 local drill:** Never dump `--schema=public` alone — RLS policies and RPCs depend on the `private` schema and `auth.users`, and indexes depend on `pg_trgm` and `btree_gist`. Use **full-cluster Supabase backups / PITR** in production, or include both `--schema=public --schema=private` plus pre-creating required extensions (`btree_gist`, `pgcrypto`, `pg_trgm`) for partial drills.

```bash
pg_dump "$DB_URL" --schema=public --schema=private --format=custom --no-owner --no-privileges -f mediflow_backup.dump
```

### Restore Procedure (Into Isolated Target Database)
```bash
createdb "$RESTORE_DB_URL_NAME"
pg_restore --no-owner --no-privileges --clean --if-exists -d "$RESTORE_DB_URL" mediflow_backup.dump
```

### Mandatory Post-Restore Verification Queries
1. Verify migration count and table row counts (`patients`, `doctors`, `appointments`, `documents`, `audit_logs`, `notifications`).
2. Verify `ENABLE` + `FORCE ROW LEVEL SECURITY` on all 18 `public` tables.
3. Verify `storage.objects` still has `0` policies (default-deny).
4. Re-run `supabase/tests/rls_and_storage_test.sql` and `supabase/tests/phase7_role_auth_audit_test.sql` against the restored database (rolled-back transactions).

### Verified Local Synthetic Drill Evidence (Phase 13)
Executed locally against PostgreSQL 15.20 using synthetic data only (temporary `mediflow_restore_drill` DB created and dropped cleanly):
- Extensions pre-created: `btree_gist`, `pgcrypto`, `pg_trgm` (plus stub `auth.users` / `auth.uid()` for isolated partial-schema test).
- Dump scope: `--schema=public --schema=private --format=custom --no-owner --no-privileges`.
- **Restored verification results:** `tables_force_rls = 18`, `secdef_functions = 80`, `triggers_public = 24`, `rls_policies_public = 25`, `departments = 5`, `hospital_settings = 1`.
- **Synthetic Storage file copy checksum:** `SHA-256` match verified (`b7aff2e8a761...` — local file simulation; real cloud bucket replication remains untested until staging exists).
- **Harmless restore notices observed (2):** `SET transaction_timeout = 0` (pg_dump client newer than PG 15 server) and `CREATE SCHEMA public` (already exists in fresh DB).
- **Not yet tested:** Full-cluster Supabase PITR restore, live cloud Storage bucket replication restore, Edge Function secret/Vault re-provisioning on a remote staging project.

---

## 3. Supabase Storage Backup & Restore

- PostgreSQL backups preserve `public.documents` **metadata only**, NOT binary objects inside `patient-documents`.
- **Required before production:** Schedule an encrypted server-side job (with read-only/scoped backup credentials) copying new/updated objects from `patient-documents` into a separate encrypted, versioned bucket (e.g., hospital-owned S3/GCS in India region).
- **Restore steps:**
  1. Restore PostgreSQL first (`public.documents` holds canonical `storage_path` and `sha256_checksum`).
  2. Restore objects from encrypted backup storage into `patient-documents` preserving exact `storage_path`.
  3. Spot-verify SHA-256 checksums against `public.documents.sha256_checksum` and verify zero public access.

---

## 4. Keys & Secrets Recovery

- Maintain encrypted escrow (NOT in Git!) for: `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `CRON_DISPATCH_SECRET`, `SITE_URL`, `ALLOWED_ORIGINS`, and DNS provider credentials.
- If any secret is suspected compromised, rotate immediately rather than restoring old compromised values (see `INCIDENT_RESPONSE.md`).
