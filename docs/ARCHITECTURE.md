# MediFlow — System Architecture

## 1. Architecture Summary

MediFlow uses a **clean, serverless-first, database-authoritative architecture** built on React + TypeScript + Supabase (PostgreSQL, Auth, Storage, Edge Functions, Cron) + Resend.

Core architectural invariant:

> **The browser is an untrusted client.** All authorization, slot conflict prevention, appointment state transitions, audit logging, signed file URL issuance, and notification scheduling are enforced server-side inside PostgreSQL and Supabase Edge Functions.

---

## 2. High-Level System Diagram

```mermaid
flowchart TB
    subgraph Clients["Frontend SPA (React + TypeScript + Tailwind + shadcn/ui)"]
        PUB["Public Site & Doctor Directory"]
        PAT["Patient Portal"]
        DOC["Doctor Portal"]
        HD["Help Desk Portal"]
        ADM["Admin Portal"]
    end

    subgraph Supabase["Supabase Platform (ap-south-1 Recommended)"]
        AUTH["Supabase Auth (JWT + Email Verification)"]
        PG["PostgreSQL Database (RLS + Exclusion Constraints + RPC Functions)"]
        STG["Supabase Storage (Private Bucket: patient-documents)"]
        EF["Supabase Edge Functions (Deno / TypeScript)"]
        CRON["pg_cron / Scheduled Triggers"]
    end

    subgraph External["External Services"]
        RESEND["Resend (Transactional Email API)"]
    end

    Clients -->|"HTTPS + JWT (anon key only)"| AUTH
    Clients -->|"PostgREST / RPC (RLS enforced)"| PG
    Clients -->|"Edge Function calls"| EF
    EF -->|"Service-role DB access (server-only)"| PG
    EF -->|"Create signed upload/download URLs"| STG
    EF -->|"Send transactional emails"| RESEND
    CRON -->|"Trigger reminder/outbox worker"| EF
    RESEND -.->|"Signed webhooks (delivery/bounce)"| EF
```

---

## 3. Architectural Layers

### 3.1 Frontend Layer (React + TypeScript + Vite)

- **Framework:** React + TypeScript (`strict: true`), Vite build tooling. *(Proposed engineering choice: Vite SPA — see `ADR-08`; client specified React, TypeScript, Tailwind CSS, `shadcn/ui`.)*
- **Styling & Components:** Tailwind CSS + `shadcn/ui` primitives styled with MediFlow design tokens (`#005450`, `#07C4A9`, `#E7F5F1`, `#FFFFFF`, `#F5F7F6`, `#263C38`).
- **State & Data Fetching:** *(Proposed engineering choices)* TanStack Query (server state, caching, optimistic-free booking invalidation) + React Hook Form + Zod (client UX validation mirroring server schemas).
- **Routing & Code Splitting:** React Router with lazy-loaded route chunks per portal (`/`, `/patient/*`, `/doctor/*`, `/helpdesk/*`, `/admin/*`).
- **UX Route Guards:** Client-side guards prevent accidental navigation and flicker — **never** relied upon for security. Every data read/write is gated by PostgreSQL RLS and server-side checks.

Recommended modular source layout (to be scaffolded in Phase 2):

```text
src/
├── app/                 # Router, providers, layouts, error boundaries
├── components/
│   ├── ui/              # shadcn/ui primitives (MediFlow themed)
│   └── shared/          # Reusable domain-neutral UI (DataTable, PageHeader, EmptyState)
├── features/
│   ├── auth/            # Login, register, verify email, password reset
│   ├── doctors/         # Directory, onboarding application, schedule editor
│   ├── patients/        # Profile, identity form, history
│   ├── appointments/    # Slot picker, booking, reschedule, cancel, alternatives
│   ├── documents/       # Uploader, document list, signed URL viewer
│   ├── helpdesk/        # Patient lookup, assisted flows (support tickets deferred — Decision 13)
│   └── admin/           # Approvals, deactivation, audit log viewer, staff mgmt
├── lib/                 # Supabase client, date/timezone helpers, formatting, errors
├── types/               # Generated Supabase DB types + domain types
└── styles/              # Design tokens & global CSS
```

### 3.2 Database Layer (PostgreSQL via Supabase)

PostgreSQL is the **system of record and concurrency authority**:

- Normalized relational schema with foreign keys, `CHECK` constraints, unique indexes, and a `btree_gist` **exclusion constraint** to make overlapping confirmed bookings mathematically impossible.
- **Transactional RPC functions** (PL/pgSQL) execute multi-table operations atomically (booking, rescheduling, cancellation, doctor deactivation impact flagging, yearly `MF-YYYY-000001` patient ID generation).
- **Row Level Security (RLS)** enabled on every table in `public`. Policies derive caller identity from `auth.uid()` and role from a trusted server-side helper function (`private.current_user_role()`).
- **Outbox pattern:** Booking/cancellation/reschedule RPCs insert pending rows into `notifications` inside the **same database transaction** as the appointment change. External email calls never occur inside DB transactions.
- **Immutable audit trail:** `audit_logs` and `appointment_events` are append-only (no `UPDATE`/`DELETE` policies for application roles).

### 3.3 Edge Functions Layer (Supabase Edge Functions — Deno/TypeScript)

Used strictly where **external I/O, secrets, privileged admin auth actions, or multi-step validation** are required:

- Issuing verified **signed upload/download URLs** for private Supabase Storage after checking RBAC and recording audit logs.
- Validating uploaded file metadata / magic bytes and confirming storage object existence.
- Privileged Supabase Auth operations (admin directly creating a doctor account, inviting Help Desk staff, disabling a user's Auth account on deactivation).
- **Notification dispatcher worker** calling Resend API, enforcing idempotency keys, handling exponential backoff retries, and processing Resend delivery webhooks.
- Rate-limited public submission endpoints (e.g., doctor onboarding application submission with server validation & abuse controls).
- Manual Help Desk email composition with template/sanitization controls (linked to patient/appointment in MVP; support-ticket linkage deferred per Decision 13).

### 3.4 Storage Layer (Supabase Storage)

- Single **private** bucket: `patient-documents` (public access disabled).
- Structured object path convention: `patients/<patient_id>/<document_id>/<sanitized_filename>`.
- Direct public URLs never exist. Access is mediated by Edge Functions verifying authorization + writing an audit log entry before issuing short-lived signed URLs (e.g., 60–300 seconds TTL).

### 3.5 Scheduling & Background Processing

- `pg_cron` (available natively in Supabase) triggers a lightweight job every 1–5 minutes that invokes the Edge Function notification worker via `pg_net` using a shared secret stored in Supabase Vault.
- The worker picks up due `notifications` rows (`status = 'pending' AND next_attempt_at <= now()`) using `FOR UPDATE SKIP LOCKED` to remain safe even if workers overlap.

---

## 4. Environment Topology

MediFlow uses four isolated environments: **Local Development**, **Supabase Dev Project**, **Staging / UAT**, and **Production** (`ap-south-1` Mumbai recommended — *pending client confirmation*).

Full environment matrices, secrets governance, migration promotion pipelines, and backup/recovery procedures (including private Storage archival) are documented in [DEPLOYMENT_AND_ENVIRONMENTS.md](file:///Users/mahendra/AI/MediFlow/docs/DEPLOYMENT_AND_ENVIRONMENTS.md).

Schema changes flow strictly through versioned SQL migrations (`supabase/migrations/`). Manual production dashboard schema edits are prohibited.

---

## 5. Key Architectural Decision Records (ADRs)

Full ADRs—including alternatives considered, trade-offs, consequences, and approval status—have been extracted into [ARCHITECTURE_DECISIONS.md](file:///Users/mahendra/AI/MediFlow/docs/ARCHITECTURE_DECISIONS.md) (`ADR-01` through `ADR-14`).

Summary highlights:
- `ADR-01` Single-hospital schema (no `tenant_id`).
- `ADR-02` `btree_gist` exclusion constraint + strict global lock ordering (`doctors` → `appointments` → `notifications`).
- `ADR-03` / `ADR-14` Transactional outbox + async worker with fencing tokens (`lock_token`) and monotonic status updates.
- `ADR-04` Separate `doctor_applications` table from `doctors`.
- `ADR-05` History-preserving new row on reschedule (`rescheduled` → `confirmed`).
- `ADR-06` Default-deny `storage.objects` + Edge Function–brokered signed URLs.
- `ADR-07` / `ADR-09` DB-backed RBAC (`profiles.role`) with column-level grants + triggers, and hardened `SECURITY DEFINER` (`search_path = ''`, `private` schema).
- `ADR-08` Proposed Vite + React SPA + Supabase serverless stack (no custom Node tier).
- `ADR-10` Provisional buffer snapshot strategy (`blocked_range`) pending Q6.
- `ADR-11` Resend recommended behind outbox worker abstraction (pending client confirmation).
- `ADR-12` / `ADR-13` Append-only ledgers + user-scoped idempotency keys.

---

## 6. Phase 8 Update — Notification Infrastructure (Local Supabase)

- **Migration `20261229000015_notification_infrastructure.sql`** extends `public.notifications`, adds `public.notification_webhook_events`, installs `pg_cron` + `pg_net`, registers the Vault-backed `mediflow_dispatch_notifications` job (`* * * * *`, safe no-op until Vault secrets exist), and provides hardened worker/webhook/Admin RPCs.
- **Edge Functions:** `supabase/functions/dispatch-notifications/index.ts`, `supabase/functions/resend-webhook/index.ts`, plus shared `_shared/email-templates.ts` and `_shared/svix.ts`.
- **Double-checked reminder suppression:** `claim_pending_notifications` validates live appointment state at claim time, and `recheck_notification_before_send` re-validates immediately before each provider HTTP call.

---

## 6. Deployment & Infrastructure Considerations

- **Frontend Hosting:** Static build deployed to a reputable CDN host (e.g., Vercel / Cloudflare Pages / Netlify) with strict security headers (`CSP`, `HSTS`, `X-Frame-Options`, `Referrer-Policy`).
- **Backend Hosting:** Managed Supabase projects per environment (Mumbai `ap-south-1` recommended) with Pro+ plan + PITR on Production.
- **Email Provider:** Transactional email provider such as Resend (`ADR-11`) with verified custom hospital domain (`SPF`, `DKIM`, `DMARC`) and HMAC-signed webhooks.
- **Storage Backups:** Scheduled encrypted off-project archival for `patient-documents` (not covered by PostgreSQL backups/PITR).
- **CI/CD (Planned):** Automated lint, typecheck, unit/RLS/concurrency tests, secret-bundle scanning, migration validation, and gated production promotion once GitHub is connected.
