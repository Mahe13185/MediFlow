# MediFlow — Architecture Decision Records (ADR)

This document formally captures MediFlow's key architectural decisions, the alternatives considered, and the rationale and trade-offs behind each choice.

> **Legend:** `Proposed (Pending Review)` = Engineering recommendation awaiting stakeholder sign-off | `Aligned` = Directly driven by confirmed client requirements.

---

## Index

| ID | Title | Status |
| --- | --- | --- |
| ADR-01 | Single-Hospital Dedicated Schema (No Multi-Tenancy) | Aligned |
| ADR-02 | PostgreSQL `btree_gist` Exclusion Constraint + Strict Lock Ordering | Aligned |
| ADR-03 | Transactional Outbox (`notifications`) + Async Resend Worker | Aligned |
| ADR-04 | Separate `doctor_applications` Table from `doctors` | Proposed (Pending Review) |
| ADR-05 | History-Preserving New Row on Reschedule (`rescheduled` → `confirmed`) | Proposed (Pending Review) |
| ADR-06 | Edge Function–Brokered Signed URLs with Default-Deny `storage.objects` | Aligned |
| ADR-07 | Database-Backed RBAC (`profiles.role`) + Column Grants & Triggers | Aligned |
| ADR-08 | Vite + React SPA + Supabase Serverless Backend (No Custom Node Tier) | Proposed (Pending Review) |
| ADR-09 | Hardened `SECURITY DEFINER` Pattern (`search_path = ''` + `private` Schema) | Proposed (Pending Review) |
| ADR-10 | Appointment Buffer Snapshot Strategy (`blocked_range`) | Provisional (Depends on Q6) |
| ADR-11 | Transactional Email Provider: Resend (Initial Recommendation) | Proposed (Pending Review) |
| ADR-12 | Append-Only Audit & Appointment Event Ledgers | Aligned |
| ADR-13 | Scoped Idempotency Keys (`booked_by`, `idempotency_key`) | Proposed (Pending Review) |
| ADR-14 | Monotonic Notification Status Updates & Fencing Tokens | Proposed (Pending Review) |

---

## ADR-01: Single-Hospital Dedicated Schema (No Multi-Tenancy)

- **Status:** Aligned *(confirmed product scope)*
- **Context:** MediFlow is commissioned for one specific hospital.
- **Decision:** Model all domain tables without a `tenant_id` column.
- **Alternatives Considered:**
  1. *Row-based multi-tenancy (`tenant_id` on every table):* Adds RLS policy complexity, index bloat, higher risk of cross-tenant leakage bugs, and unused onboarding/billing overhead.
  2. *Schema-per-tenant:* Complex migration orchestration with zero benefit for a single hospital.
- **Consequences:** Simpler, faster queries and smaller authorization blast radius. If multi-branch support within the same hospital is needed later, a `branches` / `locations` column can be added cleanly via forward migration.

---

## ADR-02: PostgreSQL `btree_gist` Exclusion Constraint + Strict Lock Ordering

- **Status:** Aligned *(implements confirmed DB-level concurrency requirement)*
- **Context:** Concurrent booking and rescheduling requests must never produce double-booked doctor slots. Frontend availability checks and naive `SELECT COUNT(*)` checks suffer from TOCTOU race conditions.
- **Decision:** Enforce overlapping-slot prevention directly in PostgreSQL via `EXCLUDE USING gist (doctor_id WITH =, tstzrange(slot_start, slot_end, '[)') WITH &&) WHERE (status IN ('confirmed','checked_in','in_consultation'))`, paired with transactional RPCs following a **global lock hierarchy**: `doctors` (sorted by `id ASC`) → `appointments` (sorted by `id ASC`) → `notifications`.
- **Alternatives Considered:**
  1. *Application-level distributed locks (Redis):* Adds new infrastructure and still leaves the database vulnerable to out-of-band writes or lock expiry bugs.
  2. *`SERIALIZABLE` isolation level globally:* Higher retry rates across unrelated transactions and harder to reason about for RPC callers.
  3. *`UNIQUE (doctor_id, slot_start)` index:* Only prevents *exact* start-time collisions; fails to catch overlapping variable-duration slots (e.g., 10:00–10:30 vs 10:15–10:45).
- **Consequences:** Mathematical overlap guarantee at commit time, zero extra infrastructure, minimal contention (per-doctor locking only). Requires `btree_gist` extension and strict lock-order discipline in all scheduling RPCs.

---

## ADR-03: Transactional Outbox (`notifications`) + Async Resend Worker

- **Status:** Aligned *(email failure must never invalidate committed booking)*
- **Context:** External email APIs experience timeouts, rate limits, and outages. Calling Resend inside a booking request risks either rolling back valid appointments or silently dropping confirmations/reminders.
- **Decision:** Write pending notification rows into `notifications` inside the **same DB transaction** as the appointment change. A scheduled `pg_cron` job triggers `dispatch-notifications` (Edge Function) to claim due rows with `FOR UPDATE SKIP LOCKED` and send emails asynchronously.
- **Alternatives Considered:**
  1. *Direct synchronous email send inside booking Edge Function:* Couples availability to third-party uptime; partial-failure ambiguity if DB commits and email call times out.
  2. *External message broker (SQS / RabbitMQ / BullMQ):* Adds operational overhead and breaks atomic dual-write guarantees with PostgreSQL without Debezium/CDC.
- **Consequences:** Booking latency stays fast and reliable; failed emails retry with exponential backoff; cancelled/rescheduled reminders are suppressed both transactionally and at send time. Introduces slight delivery delay (typically ≤ 1–5 min depending on cron interval).

---

## ADR-04: Separate `doctor_applications` Table from `doctors`

- **Status:** Proposed (Pending Review)
- **Context:** Doctors can submit public onboarding applications that require Admin approval before they can log in or receive bookings.
- **Decision:** Store pending/under-review/rejected applications in `doctor_applications`, creating a `doctors` row (and Auth user/profile) **only** upon Admin approval.
- **Alternatives Considered:**
  1. *Single `doctors` table with `approval_status`:* Forces nullable `profile_id` and `doctor_code`, requires every scheduling/directory query and RLS policy to remember `WHERE approval_status = 'approved'`, increasing accidental exposure risk.
- **Consequences:** Cleaner separation of untrusted external submissions from active hospital records. Minor additional join/link column (`created_doctor_id`) for traceability.

---

## ADR-05: History-Preserving New Row on Reschedule

- **Status:** User-preferred proposal — pending hospital/client sign-off (`AS-08`, `C-01`)
- **Context:** Rescheduling must preserve full historical appointment information and cancel stale reminders reliably. Decision 10 defines 6 main patient-facing statuses (`confirmed`, `checked_in`, `in_consultation`, `completed`, `cancelled`, `no_show`).
- **Decision:** Retain `rescheduled` as an **internal database status** on superseded rows (never overwrite `slot_start`/`slot_end` in place), linking each superseded row to its replacement via `rescheduled_to_id` / `rescheduled_from_id`. Patient-facing UI communicates that the appointment was rescheduled without exposing internal implementation details. Track `patient_reschedule_count` separately so staff/admin/deactivation reschedules never count against the patient's 2-reschedule cap (Decision 8).
- **Alternatives Considered:**
  1. *In-place `UPDATE` of `slot_start`/`slot_end` on the same row:* Destroys original slot snapshots unless duplicated solely in logs, complicates reminder idempotency keys, and risks subtle state confusion in reporting.
- **Consequences:** Every appointment row represents one immutable scheduled time window; reporting on reschedule frequency and cancellations is straightforward; `rescheduled` chains stay intact across multiple reschedules.

---

## ADR-06: Edge Function–Brokered Signed URLs with Default-Deny `storage.objects`

- **Status:** Aligned *(implements private document access control)*
- **Context:** Medical PDFs and scanned images require strict RBAC, relationship checks (doctor ↔ own patients), magic-byte validation, and audit logging on every access.
- **Decision:** Store files in a private bucket (`patient-documents`, `public = false`) with **default-deny RLS on `storage.objects` for `anon` and `authenticated`** (zero direct client read/write policies). Edge Functions authorize requests, write audit logs, and issue short-lived signed upload/download URLs (`60–120 s` download TTL recommended).
- **Alternatives Considered:**
  1. *Client-direct Storage access with `storage.objects` RLS:* Cannot cleanly enforce magic-byte inspection, SHA-256 verification, or audit logging on every download URL issuance.
  2. *Proxying full binary files through Edge Functions:* Higher memory/bandwidth usage and cold-start latency vs signed URLs.
- **Consequences:** Strong access governance and auditability without proxying large files through compute. Trade-off: an issued signed URL behaves as a short-lived bearer token until expiry (mitigated via short TTL, `no-store` headers, and zero logging of signed URLs).

---

## ADR-07: Database-Backed RBAC (`profiles.role`) + Column Grants & Triggers

- **Status:** Aligned *(never trust frontend or user-editable metadata)*
- **Context:** In Supabase Auth, end users can modify `raw_user_meta_data` / `user_metadata` via client SDKs. Relying on `user_metadata` for roles creates a critical privilege escalation vulnerability.
- **Decision:** Store authoritative roles and activation state in `public.profiles` (`role`, `is_active`), read via `private.current_user_role()`. Enforce **both** PostgreSQL column-level `UPDATE` grants (blocking `role`, `is_active`, `email`, `email_verified_at`) **and** a `BEFORE UPDATE` trigger as defense-in-depth. Auth signup triggers unconditionally assign `role = 'patient'`.
- **Alternatives Considered:**
  1. *Supabase `app_metadata` JWT claims only:* Safer than `user_metadata`, but stale until token refresh — a deactivated user could retain access for up to an hour without an extra DB check.
  2. *RLS policies alone without column grants/triggers:* RLS restricts *rows*, not *columns*, allowing self-promotion via `PATCH /profiles`.
- **Consequences:** Immediate revocation on deactivation (`is_active = false`), zero stale-role window, strong defense-in-depth. Slight indexed PK lookup per query (negligible at single-hospital scale).

---

## ADR-08: Vite + React SPA + Supabase Serverless Backend

- **Status:** Proposed (Pending Review)
- **Context:** Requested stack specifies React, TypeScript, Tailwind CSS, `shadcn/ui`, and Supabase.
- **Decision:** Use a Vite-built React SPA hosted on a CDN with Supabase PostgREST, PostgreSQL RPCs, and Edge Functions — no separate custom Express/NestJS/Next.js backend server.
- **Alternatives Considered:**
  1. *Next.js (App Router):* Useful if heavy SEO marketing pages or BFF SSR are required, but introduces an additional Node/server runtime and doubles auth cookie/session plumbing alongside Supabase Edge Functions.
  2. *Separate Express/Fastify API server:* Unnecessary operational surface area for CRUD/RPC workflows already cleanly enforced by PostgreSQL + Edge Functions.
- **Consequences:** Simpler deployment, fewer moving parts, strict type sharing via generated Supabase types. If public SEO landing requirements expand significantly later, marketing pages can be hosted separately without touching the portal app.

---

## ADR-09: Hardened `SECURITY DEFINER` Pattern (`search_path = ''` + `private` Schema)

- **Status:** Proposed (Pending Review)
- **Context:** `SECURITY DEFINER` functions run with elevated privileges and are vulnerable to search-path hijacking, accidental HTTP exposure, and missing caller checks if written carelessly.
- **Decision:** Place internal helper functions in a non-exposed `private` schema (excluded from PostgREST `db-schemas`), set `SET search_path = ''` on every `SECURITY DEFINER` function, schema-qualify all references, `REVOKE ALL` from `PUBLIC`/`anon`/`authenticated` by default, and re-verify caller identity/role/ownership internally.
- **Alternatives Considered:**
  1. *`SET search_path = public, private, pg_temp`:* Slightly shorter SQL, but still allows accidental unqualified resolution inside `public`.
  2. *Relying on caller-supplied `p_actor_id`:* Critically unsafe — allows impersonation.
- **Consequences:** Slightly more verbose SQL inside migrations, significantly smaller privilege-escalation surface.

---

## ADR-10: Appointment Buffer Snapshot Strategy (`blocked_range`)

- **Status:** User-preferred proposal — pending hospital/client sign-off (`C-04`: **default 10 minutes, Admin-configurable; pending hospital approval**)
- **Context:** Doctor appointments require buffer enforcement across every DB write path (e.g., Doctor A 10:00–10:30 blocks Doctor A until 10:40), without letting Doctor A's buffer block another doctor or falsely altering historical rows when settings change.
- **Decision:** Snapshot `buffer_minutes_snapshot` (from Admin-configurable `hospital_settings.default_buffer_minutes`, preferred initial value **10 minutes**) on each `appointments` row and maintain a plain `NOT NULL` column `blocked_range tstzrange` via a **`BEFORE INSERT OR UPDATE` trigger** computing `tstzrange(slot_start, slot_end + make_interval(mins => buffer_minutes_snapshot), '[)')`, guarded by a `CHECK` constraint (`lower(blocked_range) = slot_start AND upper(blocked_range) >= slot_end AND lower_inc(blocked_range) AND NOT upper_inc(blocked_range)`). Use `blocked_range` in the **doctor** `btree_gist` exclusion constraint (`doctor_id WITH =, blocked_range WITH &&`). Enforce the independent **patient** overlap exclusion constraint on `patient_id WITH =, tstzrange(slot_start, slot_end, '[)') WITH &&` (actual visit window, per actual `patient_id`, never primary account holder). *(Do **not** use a PostgreSQL `GENERATED ... STORED` column because `timestamptz + interval` is `STABLE`, not `IMMUTABLE`.)*
- **Alternatives Considered:**
  1. *Application/RPC check only:* Vulnerable to direct SQL writes bypassing buffer rules.
- **Consequences:** Buffer integrity is enforced atomically at DB level and insulated from retroactive schedule changes. If Q6 confirms `buffer_minutes = 0`, keep the simpler `slot_start`/`slot_end` exclusion range.

---

## ADR-11: Transactional Email Provider — Resend (Initial Recommendation)

- **Status:** Proposed (Pending Review — client requested *"such as Resend"*)
- **Context:** Need reliable transactional email delivery, custom domain SPF/DKIM/DMARC, idempotency headers, and signed delivery/bounce webhooks.
- **Decision:** Recommend **Resend** behind the `dispatch-notifications` Edge Function abstraction (no direct Resend calls from frontend or business RPCs).
- **Alternatives Considered:**
  1. *AWS SES (`ap-south-1`):* Lower per-email cost at huge volume, more IAM/SNS/bounce-pipeline setup.
  2. *Postmark / Brevo:* Comparable transactional options; easily swapped behind the outbox worker if client prefers.
- **Consequences:** Fast setup with strong DX and webhook support; vendor lock-in is isolated to a single Edge Function worker.

---

## ADR-12: Append-Only Audit & Appointment Event Ledgers

- **Status:** Aligned *(implements confirmed administrative activity logs & history preservation)*
- **Context:** Healthcare systems require tamper-evident accountability for scheduling, doctor deactivation, document access, and admin actions.
- **Decision:** Maintain separate `audit_logs` (system/security/admin actions) and `appointment_events` (appointment lifecycle ledger). Revoke `UPDATE`, `DELETE`, and `TRUNCATE` from all application roles and enforce a `BEFORE UPDATE OR DELETE` trigger raising an exception.
- **Alternatives Considered:**
  1. *Single generic log table:* Mixes high-volume UI timelines with security-sensitive admin audit data, making RLS scoping noisier.
- **Consequences:** Clear RBAC separation (`admin` only for `audit_logs`, appointment stakeholders for `appointment_events`) and strong tamper resistance. Data-retention purges (if legally mandated later) will use a documented privileged maintenance procedure.

---

## ADR-13: Scoped Idempotency Keys (`booked_by`, `idempotency_key`)

- **Status:** Proposed (Pending Review)
- **Context:** Globally unique `idempotency_key` on `appointments` risks accidental cross-user collisions or unintended appointment data disclosure on replay.
- **Decision:** Scope uniqueness to `(booked_by, idempotency_key)` (partial unique index `WHERE idempotency_key IS NOT NULL`), store a request fingerprint (or validate `doctor_id`, `patient_id`, `slot_start` match), and return `IDEMPOTENCY_CONFLICT` on parameter mismatch.
- **Alternatives Considered:**
  1. *Global `UNIQUE (idempotency_key)`:* Vulnerable to collision or cross-user replay probing if a weak/non-UUID key is reused.
- **Consequences:** Safe network retries without cross-user information leakage.

---

## ADR-14: Monotonic Notification Status Updates & Fencing Tokens

- **Status:** Proposed (Pending Review)
- **Context:** Async workers and external webhooks operate out of order; slow workers overlapping after a stale-lock timeout can double-send emails or regress `delivered` back to `sent`.
- **Decision:** Assign a `lock_token uuid` on every worker claim (`FOR UPDATE SKIP LOCKED`) and update rows conditionally (`WHERE id = $1 AND lock_token = $2 AND status = 'processing'`). Keep lease duration (`p_lease_seconds`, e.g., 300 s) strictly larger than `batch_size × http_timeout` (e.g., 10–15 rows × 10 s), and re-verify `lock_token` + appointment status immediately before each external Resend HTTP call. Enforce monotonic transitions so delayed worker writes or replayed webhooks never regress terminal/later states (`delivered`, `bounced`, `cancelled`). *(Note: fencing tokens prevent stale DB overwrites; duplicate HTTP calls on crash-mid-send rely on the provider's `Idempotency-Key` within its dedup window.)*
- **Alternatives Considered:**
  1. *Unconditional `UPDATE notifications SET status = ...`:* Prone to race conditions between worker completion and fast provider webhooks.
- **Consequences:** Eliminates out-of-order state regression and dramatically reduces duplicate sends under worker stalls.
