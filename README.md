# MediFlow

**Healthcare, connected.**

MediFlow is a dedicated, commercial hospital appointment and management platform designed for a single hospital. Built with React, TypeScript, Tailwind CSS, `shadcn/ui`, Supabase (PostgreSQL, Auth, Storage, Edge Functions, Cron), and Resend.

> **Current Status:** Phase 1 — Initial Project Foundation (Architecture & Documentation Complete).
> Application code, dependencies, and Git repository have **not** been initialized yet pending review and approval.

---

## Brand Identity

| Color | Hex | Usage |
| --- | --- | --- |
| Deep Teal | `#005450` | Primary brand, headings, primary actions |
| Turquoise | `#07C4A9` | Accents, focus rings, indicators *(pair with dark text on light fills)* |
| Soft Mint | `#E7F5F1` | Subtle tints, selected slots, callouts |
| White | `#FFFFFF` | Cards, forms, modals |
| Background | `#F5F7F6` | Page canvas |
| Primary Text | `#263C38` | Body copy and primary UI text |

---

## Documentation

All architectural, database, security, workflow, and delivery planning lives in `docs/`:

- [Project Overview](file:///Users/mahendra/AI/MediFlow/docs/PROJECT_OVERVIEW.md) — Product identity, scope, design tokens, non-goals.
- [Requirements](file:///Users/mahendra/AI/MediFlow/docs/REQUIREMENTS.md) — Confirmed requirements, assumptions, and open client questions.
- [Architecture](file:///Users/mahendra/AI/MediFlow/docs/ARCHITECTURE.md) — System architecture, layers, high-level topology.
- [Architecture Decisions (ADRs)](file:///Users/mahendra/AI/MediFlow/docs/ARCHITECTURE_DECISIONS.md) — Formal ADRs, alternatives considered, trade-offs, and status.
- [Deployment & Environments](file:///Users/mahendra/AI/MediFlow/docs/DEPLOYMENT_AND_ENVIRONMENTS.md) — Local, dev, staging, and production strategy, secrets, migrations, backups & recovery.
- [Database Design](file:///Users/mahendra/AI/MediFlow/docs/DATABASE_DESIGN.md) — Normalized PostgreSQL schema, exclusion constraints, transaction boundaries.
- [User Roles & Permissions](file:///Users/mahendra/AI/MediFlow/docs/USER_ROLES_AND_PERMISSIONS.md) — RBAC matrix, RLS policies, minimum-necessary access.
- [Appointment Workflow](file:///Users/mahendra/AI/MediFlow/docs/APPOINTMENT_WORKFLOW.md) — Automatic confirmation, atomic booking, reschedule/cancel, deactivation handling.
- [Security](file:///Users/mahendra/AI/MediFlow/docs/SECURITY.md) — Threat model, Auth/Storage security, audit logs, DPDP Act alignment.
- [API Specification](file:///Users/mahendra/AI/MediFlow/docs/API_SPECIFICATION.md) — RPC functions, Edge Functions, error contract, idempotency.
- [Notification Workflow](file:///Users/mahendra/AI/MediFlow/docs/NOTIFICATION_WORKFLOW.md) — Outbox pattern, Resend delivery, 24h reminders, retries.
- [Development Roadmap](file:///Users/mahendra/AI/MediFlow/docs/DEVELOPMENT_ROADMAP.md) — 12-phase delivery plan and exit criteria.

---

## Engineering Principles

- Database-authoritative security and concurrency (RLS + `btree_gist` exclusion constraints + atomic RPCs).
- Zero service-role keys in frontend code.
- Transactional outbox for emails — failed emails never invalidate committed appointments.
- Synthetic data only in development, staging, tests, and screenshots.
- Forward-only SQL migrations for all schema changes.

---

## Next Step

Review the foundation documentation and resolve the priority open questions listed in [REQUIREMENTS.md](file:///Users/mahendra/AI/MediFlow/docs/REQUIREMENTS.md#L121-L157). Upon approval, proceed to **Phase 2: Project Initialization & Design System**.
