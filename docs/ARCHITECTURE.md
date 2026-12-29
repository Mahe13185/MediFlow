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

- **Framework:** React + TypeScript (`strict: true`), Vite build tooling. *(Assumption: Vite SPA; no SSR requirement identified for v1. Public SEO needs can be reconsidered if marketing pages require server rendering.)*
- **Styling & Components:** Tailwind CSS + `shadcn/ui` primitives styled with MediFlow design tokens (`#005450`, `#07C4A9`, `#E7F5F1`, `#FFFFFF`, `#F5F7F6`, `#263C38`).
- **State & Data Fetching:** TanStack Query (server state, caching, optimistic-free booking invalidation) + React Hook Form + Zod (client UX validation mirroring server schemas).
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
│   ├── helpdesk/        # Patient lookup, assisted flows, support tickets
│   └── admin/           # Approvals, deactivation, audit log viewer, staff mgmt
├── lib/                 # Supabase client, date/timezone helpers, formatting, errors
├── types/               # Generated Supabase DB types + domain types
└── styles/              # Design tokens & global CSS
```

### 3.2 Database Layer (PostgreSQL via Supabase)

PostgreSQL is the **system of record and concurrency authority**:

- Normalized relational schema with foreign keys, `CHECK` constraints, unique indexes, and a `btree_gist` **exclusion constraint** to make overlapping confirmed bookings mathematically impossible.
- **Transactional RPC functions** (PL/pgSQL) execute multi-table operations atomically (booking, rescheduling, cancellation, doctor deactivation impact flagging, MRN/UHID assignment).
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
- Manual Help Desk email composition with template/sanitization controls and ticket linkage.

### 3.4 Storage Layer (Supabase Storage)

- Single **private** bucket: `patient-documents` (public access disabled).
- Structured object path convention: `patients/<patient_id>/<document_id>/<sanitized_filename>`.
- Direct public URLs never exist. Access is mediated by Edge Functions verifying authorization + writing an audit log entry before issuing short-lived signed URLs (e.g., 60–300 seconds TTL).

### 3.5 Scheduling & Background Processing

- `pg_cron` (available natively in Supabase) triggers a lightweight job every 1–5 minutes that invokes the Edge Function notification worker via `pg_net` using a shared secret stored in Supabase Vault.
- The worker picks up due `notifications` rows (`status = 'pending' AND next_attempt_at <= now()`) using `FOR UPDATE SKIP LOCKED` to remain safe even if workers overlap.

---

## 4. Environment Topology

| Environment | Purpose | Data Policy |
| --- | --- | --- |
| **Local Development** | Supabase CLI local stack + Vite dev server | Synthetic seed data only. Zero real PHI. |
| **Staging / UAT** | Client review, QA, concurrency & RLS testing, Resend sandbox/test domain | Synthetic test data only. Separate Supabase project & keys. |
| **Production** | Live hospital operations (`ap-south-1` recommended) | Real PHI. Daily backups + PITR, restricted access, monitored logs. |

Schema changes flow strictly through versioned SQL migrations (`supabase/migrations/`). Manual production dashboard schema edits are prohibited.

---

## 5. Key Architectural Decision Records (ADRs)

| ADR | Decision | Rationale |
| --- | --- | --- |
| **ADR-01** | Single-hospital schema (no `tenant_id`) | Matches confirmed requirement; reduces query/RLS complexity and blast radius of authorization bugs. |
| **ADR-02** | `btree_gist` exclusion constraint + transactional RPC for booking | Guarantees zero double bookings under race conditions regardless of frontend bugs or parallel requests. |
| **ADR-03** | Transactional outbox (`notifications` table) + async Resend worker | Guarantees email provider outages never roll back or corrupt committed appointments; supports safe retries and cancellation suppression. |
| **ADR-04** | Separate `doctor_applications` table from `doctors` | Keeps unapproved applicants strictly out of scheduling tables, foreign keys, and public directory queries. |
| **ADR-05** | New row on reschedule (`rescheduled` -> `confirmed`) | Preserves immutable history, avoids mutating timestamps/notification bindings, keeps exclusion constraint clean. |
| **ADR-06** | Edge Function brokered signed URLs for documents | Ensures every document access is RBAC-verified and audit-logged, unlike static public or overly permissive client storage policies. |
| **ADR-07** | Role stored in DB (`profiles.role`) — **never** user-editable `user_metadata` | Supabase `user_metadata` can be modified by end users via `auth.updateUser()`. Authorization must read trusted DB state (or protected `app_metadata` synced by server). |
| **ADR-08** | Vite React SPA instead of Next.js for initial stack | Requested stack specifies React + TypeScript + Tailwind + shadcn/ui + Supabase. A static SPA hosted on a CDN with Supabase Edge Functions simplifies ops and avoids managing an extra Node runtime. |

---

## 6. Deployment & Infrastructure Considerations

- **Frontend Hosting:** Static build deployed to a reputable CDN host (e.g., Vercel / Cloudflare Pages / Netlify) with strict security headers (`CSP`, `HSTS`, `X-Frame-Options`, `Referrer-Policy`).
- **Backend Hosting:** Managed Supabase project (Mumbai `ap-south-1` recommended) with Pro+ plan for automated daily backups, PITR, log drains, and no project pausing.
- **Email Provider:** Resend with verified custom hospital domain (`SPF`, `DKIM`, `DMARC` configured) and webhook signing secret stored in Edge Function secrets.
- **CI/CD (Planned):** Automated lint, typecheck, unit/integration tests, migration validation, and gated production deployment once GitHub is connected.
