# MediFlow — Project Overview

> **Healthcare, connected.**

## 1. Document Purpose

This document establishes the product vision, scope, guiding principles, design identity, and stakeholder alignment for **MediFlow**, a dedicated commercial hospital appointment and management platform. It serves as the entry point for engineering, product, design, and client review.

> **Status:** Initial Project Foundation — Pending Client & Stakeholder Review. No application code or dependencies have been initialized yet.

---

## 2. Product Identity

| Attribute | Value |
| --- | --- |
| **Product Name** | MediFlow |
| **Tagline** | Healthcare, connected. |
| **Product Type** | Dedicated Hospital Appointment & Management Platform |
| **Deployment Model** | Single-hospital dedicated instance (non-multi-tenant) |
| **Target Environment** | Commercial production healthcare operations |
| **Primary Timezone** | `Asia/Kolkata` (IST) *(Proposed assumption; stored in UTC in database — confirm with client)* |
| **Primary Region** | India (`ap-south-1` Mumbai recommended — *pending client confirmation*) |

### Single-Hospital Architecture Decision

MediFlow is being built for **one specific hospital**. We intentionally exclude multi-tenant SaaS constructs (`tenant_id` columns, tenant billing, cross-tenant RLS, subdomain provisioning) to reduce complexity, sharpen security guarantees, and accelerate reliable delivery. If multi-branch support within the same hospital is required later, a `locations` / `branches` dimension can be introduced via a controlled migration without redesigning core domain entities.

---

## 3. Problem Statement & Objectives

Hospitals routinely struggle with fragmented appointment scheduling, manual booking approvals, phone-heavy help desk queues, lost paper documents, missed reminders, and weak auditability around sensitive patient records.

MediFlow aims to provide:

1. **Frictionless, reliable self-service booking** with **automatic confirmation** backed by database-level concurrency guarantees (zero double bookings).
2. **Operational control for hospital staff** covering doctor onboarding, schedule management, leave/holiday blocking, safe doctor deactivation, and help desk assistance.
3. **Trustworthy communication** with automated booking confirmations, 24-hour reminders, cancellation/reschedule notices, and resilient email retry handling.
4. **Secure patient document handling** with private storage, access-controlled signed URLs, and complete audit logging.
5. **A calm, welcoming digital experience** inspired by the clarity and humanism of modern healthcare platforms, expressed through an original MediFlow design system.

---

## 4. User Groups

| Role | Primary Responsibilities |
| --- | --- |
| **Patient** | Self-register with verified email, manage profile, browse doctors/availability, book/reschedule/cancel appointments, view history, view permitted documents *(upload rights & patient-initiated support tickets pending Q13 & Q18)*. |
| **Doctor** | Submit onboarding application (or accept admin invitation), view own appointments and associated patient documents *(direct schedule/leave self-editing vs. admin approval pending Q11)*. |
| **Administrator** | Govern doctors (add, approve/reject onboarding, deactivate), oversee departments/schedules, manage patients, appointments, help desk staff, and review audit logs. |
| **Receptionist / Help Desk Staff** | Look up and identify patients, inspect appointment lists, assist with booking/rescheduling/cancellation, track support tickets, send patient emails. |

Detailed authorization boundaries are defined in [USER_ROLES_AND_PERMISSIONS.md](file:///Users/mahendra/AI/MediFlow/docs/USER_ROLES_AND_PERMISSIONS.md).

---

## 5. Brand & Design System Foundation

Visual inspiration is drawn from the calm, modern, human-centered qualities of Amazon One Medical without copying its logo, assets, or layouts.

### Color Palette

| Token | Hex | Intended Usage | Accessibility Note |
| --- | --- | --- | --- |
| Deep Teal | `#005450` | Primary brand color, headings, primary buttons, active nav, icons | Strong contrast on White (`~8.7:1`), Soft Mint (`~7.9:1`), and Background (`~8.1:1`) — WCAG AAA for normal text. |
| Turquoise | `#07C4A9` | Accent highlights, focus rings, status indicators, subtle chart accents | **Do not use as text on white/light backgrounds** (`~2.2:1`). Pair with `#005450` or `#263C38` text when used as a soft badge/button fill. |
| Soft Mint | `#E7F5F1` | Subtle surface tint, selected slots, callout banners, hover fills | Use `#005450` or `#263C38` for foreground text. |
| White | `#FFFFFF` | Cards, modals, forms, primary surfaces | Elevated surface over `#F5F7F6` canvas. |
| Background | `#F5F7F6` | Application canvas / page background | Reduces visual fatigue while keeping crisp contrast with white cards. |
| Primary Text | `#263C38` | Body copy, labels, table cells | Strong contrast on White (`~11.8:1`) and Soft Mint (`~10.7:1`). |

*(Secondary semantic colors for error, warning, info, and muted text will be finalized during Phase 2 design system setup with verified WCAG 2.1 AA contrast ratios.)*

### Design Principles

- **Minimal and premium:** Generous whitespace, restrained visual chrome, clear elevation hierarchy.
- **Healthcare-focused & human-centered:** Plain-language microcopy, calm status wording, reassuring confirmation states.
- **Typography & hierarchy:** Clean sans-serif pairing (e.g., Inter or Plus Jakarta Sans — finalized in Phase 2), tabular numerals (`tabular-nums`) for times, dates, and patient IDs.
- **Accessible by default:** WCAG 2.1 AA minimum, visible keyboard focus rings, semantic landmarks, screen-reader labels for slot pickers and dialogs.
- **Responsive:** Desktop-first operational efficiency for Admin/Help Desk/Doctors; mobile-first ergonomics for Patients.
- **Subtle motion:** Short, purposeful transitions respecting `prefers-reduced-motion`.

---

## 6. Explicit Non-Goals (Out of Scope for v1)

Unless explicitly requested by the client in writing, v1 does **not** include:

- Multi-tenant SaaS architecture or hospital marketplace features.
- Online payment processing, insurance claims, or hospital billing/invoicing.
- Electronic Medical Records (EMR/EHR) charting, prescriptions (e-Rx), lab analyzer integrations, or pharmacy inventory.
- Native iOS/Android mobile apps (responsive web app first).
- Telemedicine video consultations (architecture remains extensible).
- SMS / WhatsApp notifications (transactional email provider such as Resend is proposed for v1; SMS/WhatsApp is an open question).
- ABDM / ABHA national health ID integration (listed as an open question pending client requirements).

---

## 7. Documentation Index

| Document | Purpose |
| --- | --- |
| [REQUIREMENTS.md](file:///Users/mahendra/AI/MediFlow/docs/REQUIREMENTS.md) | Confirmed requirements, assumptions, non-functional requirements, open client questions. |
| [ARCHITECTURE.md](file:///Users/mahendra/AI/MediFlow/docs/ARCHITECTURE.md) | System architecture, frontend/backend layering, high-level topology. |
| [ARCHITECTURE_DECISIONS.md](file:///Users/mahendra/AI/MediFlow/docs/ARCHITECTURE_DECISIONS.md) | Formal Architecture Decision Records (ADRs), alternatives considered, trade-offs. |
| [DEPLOYMENT_AND_ENVIRONMENTS.md](file:///Users/mahendra/AI/MediFlow/docs/DEPLOYMENT_AND_ENVIRONMENTS.md) | Local, dev, staging, and production strategy, secrets, migrations, backups & recovery. |
| [DATABASE_DESIGN.md](file:///Users/mahendra/AI/MediFlow/docs/DATABASE_DESIGN.md) | Normalized PostgreSQL schema, constraints, indexes, concurrency design. |
| [USER_ROLES_AND_PERMISSIONS.md](file:///Users/mahendra/AI/MediFlow/docs/USER_ROLES_AND_PERMISSIONS.md) | Role definitions, permission matrix, RLS & Edge Function enforcement. |
| [APPOINTMENT_WORKFLOW.md](file:///Users/mahendra/AI/MediFlow/docs/APPOINTMENT_WORKFLOW.md) | Booking engine, atomic slot reservation, state machine, reschedule/cancel/deactivation flows. |
| [SECURITY.md](file:///Users/mahendra/AI/MediFlow/docs/SECURITY.md) | Threat model, RLS, storage security, audit logging, Indian DPDP Act alignment. |
| [API_SPECIFICATION.md](file:///Users/mahendra/AI/MediFlow/docs/API_SPECIFICATION.md) | RPC functions, Edge Functions, contracts, validation, error codes. |
| [NOTIFICATION_WORKFLOW.md](file:///Users/mahendra/AI/MediFlow/docs/NOTIFICATION_WORKFLOW.md) | Transactional outbox, Resend integration, 24h reminders, idempotency, retries. |
| [DEVELOPMENT_ROADMAP.md](file:///Users/mahendra/AI/MediFlow/docs/DEVELOPMENT_ROADMAP.md) | Dependency-adjusted 12-phase delivery plan, exit criteria, testing gates. |
