# MediFlow — User Roles & Permissions

## 1. Security Principle

**Frontend role checks are purely cosmetic.** Every read, insert, update, delete, RPC execution, Edge Function invocation, and Storage URL issuance is strictly authorized on the server using:

1. **PostgreSQL Row Level Security (RLS)** on every table in `public`.
2. **Trusted role helper functions** in a non-exposed `private` schema (e.g., `private.current_user_role()` reading `profiles.role` for `auth.uid()`, **never** `auth.jwt()->'user_metadata'`).
3. **Explicit role + ownership guards** inside `SECURITY DEFINER` RPCs and Edge Functions.

---

## 2. Role Definitions

| Role Key | Display Name | How Accounts Are Created |
| --- | --- | --- |
| `patient` | Patient | Self-registration via email + required email verification (or future Help Desk assisted flow if client approves). |
| `doctor` | Doctor | Created **only** by Admin directly or via Admin approval of a `doctor_applications` record. |
| `admin` | Administrator | Provisioned securely during deployment or by an existing Admin via protected server workflow. Never self-registered. |
| `receptionist` | Receptionist / Help Desk Staff | Provisioned/invited **only** by Admin via protected server workflow. Never self-registered. |

*(Unauthenticated visitors have Postgres role `anon` and may only browse active public departments, active doctors' public profile summaries, and submit a rate-limited doctor onboarding application via Edge Function.)*

---

## 3. Permission Matrix

Legend: **Yes** = Allowed | **Own** = Scoped to own record/assigned patients | **Meta** = Metadata only (no file content) | **Cond** = Conditional / Pending client sign-off | **No** = Denied

| Capability / Resource | Anonymous | Patient | Doctor | Receptionist (Help Desk) | Admin |
| --- | :---: | :---: | :---: | :---: | :---: |
| View active departments & public doctor directory | Yes | Yes | Yes | Yes | Yes |
| View doctor available slots | Yes *(no patient info)* | Yes | Yes | Yes | Yes |
| Submit doctor onboarding application | Yes *(Edge Fn)* | No | No | No | Yes |
| Review / approve / reject doctor applications | No | No | No | No | Yes |
| Add / edit / deactivate doctors | No | No | No | No | Yes |
| Edit own doctor bio / profile subset | No | No | Own | No | Yes |
| Manage doctor weekly schedules | No | No | Own *(Cond: approval?)* | No | Yes |
| Manage doctor leave / unavailability | No | No | Own *(Cond: approval?)* | No | Yes |
| Manage hospital-wide holidays | No | No | No | No | Yes |
| Register patient account (self) | Yes | — | — | — | — |
| Search / look up patients | No | No | Assigned only | Yes *(min necessary)* | Yes |
| View patient profile | No | Own | Own-appt patients | Yes *(contact/ID)* | Yes |
| Edit patient profile | No | Own *(safe fields)* | No | Cond *(contact corrections)* | Yes |
| Book appointment (self) | No | Own *(verified email)* | No | — | — |
| Book appointment (on behalf of patient) | No | No | No | Yes | Yes |
| View appointments | No | Own | Own | Yes | Yes |
| Reschedule appointment | No | Own *(cutoff policy)* | No | Yes | Yes |
| Cancel appointment | No | Own *(cutoff policy)* | No *(request via staff)* | Yes | Yes |
| Mark `checked_in` / `in_consultation` / `completed` / `no_show` | No | No | Own (`confirmed→completed`, `checked_in→in_consultation/completed`, `confirmed→no_show` — Q10) | `confirmed→checked_in`, `confirmed/checked_in→no_show` — Q10 | Yes (Q10) |
| View appointment history / events | No | Own | Own | Yes | Yes |
| Upload patient document | No | Cond *(Q18)* | Cond *(own-appt — Q18)* | Cond *(Q12/Q18)* | Yes |
| View / download patient document | No | Own | Own-appt patients | Cond *(Meta default — Q12)* | Yes *(audit logged)* |
| Archive patient document | No | No | No | No | Yes |
| View / manage support tickets | No | Cond *(own — Q13)* | No | Yes | Yes |
| Send outbound Help Desk email to patient | No | No | No | Yes *(logged)* | Yes *(logged)* |
| View failed notification statuses | No | No | No | Own tickets / lookup | Yes |
| Manage Help Desk staff accounts | No | No | No | No | Yes |
| View `audit_logs` | No | No | No | No | Yes *(read-only)* |
| Modify / delete `audit_logs` or `appointment_events` | **No** | **No** | **No** | **No** | **No** |

---

## 4. Row Level Security (RLS) Policy Strategy

Every table in `public` has `ALTER TABLE <table> ENABLE ROW LEVEL SECURITY;` and `FORCE ROW LEVEL SECURITY;` where appropriate.

### Helper Functions (`private` schema — not exposed via PostgREST)

- `private.current_user_role()` → returns `profiles.role` for `auth.uid()` if `is_active = true`, else `NULL`.
- `private.current_patient_id()` → returns `patients.id` where `profile_id = auth.uid()`.
- `private.current_doctor_id()` → returns `doctors.id` where `profile_id = auth.uid()`.
- `private.is_staff()` → returns `true` for `'admin'` or `'receptionist'`.
- `private.doctor_has_patient_relationship(target_patient_id uuid)` → returns `true` if the current doctor has at least one active or completed appointment (`status IN ('confirmed','checked_in','in_consultation','completed')`) with `target_patient_id` *(strictly scopes doctor PHI access to their own patients; excludes `cancelled` and `rescheduled`-away rows. **Unresolved hospital policy:** exact post-visit retention/lookback duration for completed visits—e.g., indefinite vs. 90 days vs. 1 year—and whether deactivated doctors retain any read-only historical view are pending client sign-off under Q15/Q21; no duration is assumed yet.)*

### Hardening Checklist for Views & Column Grants

- **Column-level `UPDATE` grants + triggers (`ADR-07`):** Revoke broad `UPDATE` on `profiles`, `patients`, and `doctors`; grant only user-mutable columns and reject protected column changes via `BEFORE UPDATE` trigger.
- **`profiles` `INSERT` denied to clients:** Auth `AFTER INSERT` trigger unconditionally sets `role = 'patient'`, ignoring any `raw_user_meta_data->>'role'`.
- **PostgreSQL view safety:** Staff views (`helpdesk_patient_summary_view`) must declare `WITH (security_invoker = true)` so underlying table RLS is enforced. Intentional public views (`public_doctors_view`, `public_departments_view`) expose only whitelisted non-sensitive active fields; raw `doctors` table is never granted to `anon`.
- **`storage.objects` default deny:** Zero direct client RLS policies on `patient-documents` (`ADR-06`); access flows exclusively via Edge Functions issuing short-lived signed URLs.

### Key Table Policies (Summary)

- **`profiles`:**
  - `SELECT`: self, `admin`, or `receptionist` (limited columns via view/RPC for lookup).
  - `UPDATE`: self may only update `full_name` and `phone` (enforced via column privileges / trigger blocking changes to `role`, `is_active`, `email_verified_at`).
  - `INSERT` / `DELETE`: server/service-role or Auth trigger only.
- **`patients`:**
  - `SELECT`: self (`profile_id = auth.uid()`), `admin`, `receptionist`, or `doctor` with `doctor_has_patient_relationship(id)`.
  - `UPDATE`: self (allowed mutable fields only; `patient_code` immutable) or `admin`.
- **`doctors`:**
  - Public directory exposed via a **restricted view** (`public_doctors_view`) containing only safe fields (`id`, `department_id`, `full_name`, `specialty`, `qualifications`, `bio`, `consultation_duration_minutes`) for `status = 'active'` — never exposing `email`, `phone`, `license_number` (unless client wants license public), or deactivation reasons to `anon`/patients.
  - Direct table `SELECT`: owning doctor, `admin`, `receptionist`.
  - Mutations: `admin` only (and doctor bio subset via RPC).
- **`appointments`:**
  - `SELECT`: patient (`patient_id = current_patient_id()`), doctor (`doctor_id = current_doctor_id()`), `admin`, `receptionist`.
  - **Direct `INSERT` / `UPDATE` / `DELETE` disabled for all client roles.** All state changes go through validated transactional RPC functions (`book_appointment`, `reschedule_appointment`, `cancel_appointment`, etc.).
- **`documents`:**
  - `SELECT`: owning patient, `admin`, or `doctor` with active relationship; Help Desk access gated by client decision Q12 (metadata only by default).
  - `INSERT` / finalize / download URL issuance: brokered via Edge Functions.
- **`audit_logs` & `appointment_events`:**
  - `SELECT`: `audit_logs` = `admin` only; `appointment_events` = scoped to who can view the parent appointment.
  - `INSERT`: inside trusted `SECURITY DEFINER` RPCs / Edge Functions only.
  - `UPDATE` / `DELETE`: **Denied to everyone** (append-only).
- **`notifications`:**
  - `SELECT`: `admin` only (and scoped status RPC for Help Desk ticket view).
  - Mutations: internal RPCs and Edge Function worker only.

---

## 5. Minimum Necessary Access (Healthcare Best Practice)

- **Doctors** can only see records and documents for patients who have (or had) an appointment with **that doctor** — not arbitrary hospital patients.
- **Receptionist / Help Desk** can search and manage scheduling/logistics without seeing sensitive medical PDFs/images by default (unless client confirms otherwise in Q12).
- **Deactivated accounts** (`profiles.is_active = false`) immediately lose access in RLS helper checks on their very next request, even before an existing JWT expires.
