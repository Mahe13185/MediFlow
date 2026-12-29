# MediFlow

**Healthcare, connected.**

MediFlow is a dedicated, commercial hospital appointment and management platform designed for a single hospital. Built with React, TypeScript, Tailwind CSS, `shadcn/ui`, Supabase (PostgreSQL, Auth, Storage, Edge Functions, Cron), and Resend.

> **Current Status:** Phase 2 — Project Initialization & Design System.
> React, TypeScript (`strict`), Vite, Tailwind CSS v4, `shadcn/ui` primitives, routing shells, linting, formatting, and unit tests are initialized. Database migrations, authentication, appointment booking, notifications, and document uploads are **not** yet implemented.

---

## Local Development Setup

### Prerequisites

- **Node.js:** v20+ (verified on `v20.20.2`)
- **npm:** v10+ (verified on `10.8.2`)

### Steps

```bash
# 1. Install dependencies
npm install

# 2. Create local environment file (browser-safe variables only)
cp .env.example .env.local

# 3. Start the development server (http://localhost:5173)
npm run dev
```

> **Security Rule:** Only `VITE_*` public configuration belongs in `.env.local`. Never place `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, database passwords, or webhook secrets in frontend environment files.

### Available Scripts

| Command                | Purpose                                                        |
| ---------------------- | -------------------------------------------------------------- |
| `npm run dev`          | Start Vite dev server on `http://localhost:5173`               |
| `npm run build`        | Type-check (`tsc -b`) and build production bundle into `dist/` |
| `npm run preview`      | Preview the built production bundle locally                    |
| `npm run typecheck`    | Run strict TypeScript type-checking (`tsc --noEmit`)           |
| `npm run lint`         | Run ESLint (type-aware TypeScript + React Hooks checks)        |
| `npm run format`       | Format files with Prettier                                     |
| `npm run format:check` | Verify Prettier formatting                                     |
| `npm run test`         | Run Vitest unit and component tests once                       |
| `npm run test:watch`   | Run Vitest in interactive watch mode                           |
| `npm run check`        | Run typecheck, lint, format check, and tests together          |

### Portal Preview Routes

- `/` — Public overview & portal directory
- `/design-system` — Live MediFlow tokens, typography, accessible components & status badges
- `/auth` — Phase 4 placeholder (no fake login)
- `/patient` — Patient portal UI shell
- `/doctor` — Doctor portal UI shell
- `/helpdesk` — Help Desk portal UI shell
- `/admin` — Admin portal UI shell

---

## Brand Identity

| Color        | Hex       | Usage                                                                   |
| ------------ | --------- | ----------------------------------------------------------------------- |
| Deep Teal    | `#005450` | Primary brand, headings, primary actions                                |
| Turquoise    | `#07C4A9` | Accents, focus rings, indicators _(pair with dark text on light fills)_ |
| Soft Mint    | `#E7F5F1` | Subtle tints, selected slots, callouts                                  |
| White        | `#FFFFFF` | Cards, forms, modals                                                    |
| Background   | `#F5F7F6` | Page canvas                                                             |
| Primary Text | `#263C38` | Body copy and primary UI text                                           |

---

## Documentation

All architectural, database, security, workflow, and delivery planning lives in `docs/`:

- [Project Overview](file:///Users/mahendra/AI/MediFlow/docs/PROJECT_OVERVIEW.md) — Product identity, scope, design tokens, non-goals.
- [Client Decision Register](file:///Users/mahendra/AI/MediFlow/docs/CLIENT_DECISION_REGISTER.md) — 17 round-1 user-preferred proposals (pending hospital/client sign-off), open questions, deferred features, and design conflicts.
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

Review the updated requirements baseline and [CLIENT_DECISION_REGISTER.md](file:///Users/mahendra/AI/MediFlow/docs/CLIENT_DECISION_REGISTER.md) (`User-preferred proposal — pending hospital/client sign-off`), resolve the open hospital/legal confirmations and conflicts `C-01`–`C-06`, and then approve **Phase 3: Supabase Configuration & Database Migrations**.
