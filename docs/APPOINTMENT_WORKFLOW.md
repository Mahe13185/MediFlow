# MediFlow — Appointment Workflow & Booking Engine

## 1. Core Business Rule

> **Automatic Confirmation:** Normal appointments are automatically set to **`confirmed`** immediately after server-side validation and atomic database slot reservation. They do **not** require manual administrator approval.

---

## 2. Appointment State Machine (Single Source of Truth)

All status transitions in `DATABASE_DESIGN.md`, `API_SPECIFICATION.md`, and `USER_ROLES_AND_PERMISSIONS.md` must conform to this exact transition table.

```mermaid
stateDiagram-v2
    [*] --> confirmed : book_appointment() [atomic reservation]
    confirmed --> rescheduled : reschedule_appointment() [creates linked confirmed row]
    confirmed --> cancelled : cancel_appointment()
    confirmed --> checked_in : check-in [optional Q10]
    confirmed --> no_show : missed visit [optional Q10]
    confirmed --> completed : direct completion [if check-in disabled]
    checked_in --> in_consultation : start visit [optional Q10]
    checked_in --> completed : finish visit [if in_consultation skipped]
    checked_in --> cancelled : patient leaves before consult [staff/admin]
    checked_in --> no_show : left without notice [staff/admin]
    in_consultation --> completed : finish visit [optional Q10]
    rescheduled --> [*]
    cancelled --> [*]
    completed --> [*]
    no_show --> [*]
```

> **Decision Status Note:** Preferred policies reflected below (Decisions 5–11, 14) are tracked in [CLIENT_DECISION_REGISTER.md](file:///Users/mahendra/AI/MediFlow/docs/CLIENT_DECISION_REGISTER.md) as **`User-preferred proposal — pending hospital/client sign-off`**.

> **`C-01` (Proposed Resolution — User-Preferred, Pending Hospital/Client Sign-Off):** Retain `rescheduled` as an **internal database status** for superseded rows linking to their replacement (`rescheduled_to_id` / `rescheduled_from_id`), preserving original history. Keep the **6 main patient-facing statuses** (`confirmed`, `checked_in`, `in_consultation`, `completed`, `cancelled`, `no_show`); patient-facing UI communicates that the appointment was rescheduled without exposing internal implementation details.

### Canonical Transition & Authorization Table

| From Status | To Status | Trigger / RPC | Allowed Roles | Conditional? |
| --- | --- | --- | --- | --- |
| *(none)* | `confirmed` | `book_appointment` | `patient` (`can_book`, verified), `receptionist`, `admin` | Confirmed rule |
| `confirmed` | `rescheduled` *(see `C-01`)* | `reschedule_appointment` | `patient` (≥ 6h cutoff, max 2 patient reschedules; waived if flagged), `receptionist`, `admin` | `ADR-05` / Decision 8 |
| `confirmed` | `cancelled` | `cancel_appointment` | `patient` (≥ 6h cutoff; waived if flagged), `receptionist`, `admin` | Confirmed rule *(doctors cannot cancel directly — Q21)* |
| `confirmed` | `checked_in` | `transition_appointment_status` | `receptionist`, `admin` | Decision 10 *(pending sign-off)* |
| `confirmed` | `no_show` | `transition_appointment_status` | `doctor` (own), `receptionist`, `admin` | Decision 10 *(pending sign-off)* |
| `confirmed` | `completed` | `transition_appointment_status` | `doctor` (own), `admin` *(when check-in skipped)* | Decision 10 *(pending sign-off)* |
| `checked_in` | `in_consultation` | `transition_appointment_status` | `doctor` (own), `admin` | Decision 10 *(pending sign-off)* |
| `checked_in` | `completed` | `transition_appointment_status` | `doctor` (own), `admin` | Decision 10 *(pending sign-off)* |
| `checked_in` | `cancelled` | `cancel_appointment` | `receptionist`, `admin` *(requires reason)* | Decision 10 *(pending sign-off)* |
| `checked_in` | `no_show` | `transition_appointment_status` | `receptionist`, `admin` *(requires reason)* | Decision 10 *(pending sign-off)* |
| `in_consultation` | `completed` | `transition_appointment_status` | `doctor` (own), `admin` | Decision 10 *(pending sign-off)* |

*(Note: Terminal-state error corrections—e.g., accidental `no_show`—are restricted to a future audited Admin override if requested; never silently mutated.)*

| Status | Terminal? | Blocks Doctor Slot? | Receives 24h Reminder? |
| --- | :---: | :---: | :---: |
| `confirmed` | No | **Yes** | **Yes** (if start > 24h from booking — `AS-06`) |
| `checked_in` *(Q10)* | No | **Yes** | No |
| `in_consultation` *(Q10)* | No | **Yes** | No |
| `completed` | Yes | No | No |
| `cancelled` | Yes | No *(slot freed immediately)* | **No** *(suppressed)* |
| `rescheduled` | Yes | No *(old slot freed immediately)* | **No** *(suppressed; new row has its own)* |
| `no_show` *(Q10)* | Yes | No | No |

---

## 3. End-to-End Booking Flow

```mermaid
sequenceDiagram
    actor U as Patient / Staff
    participant FE as React App
    participant RPC as PostgreSQL book_appointment()
    participant OUT as notifications (Outbox)
    participant W as Cron + Edge Worker
    participant R as Resend API

    U->>FE: Select doctor & available slot
    FE->>RPC: book_appointment(doctor_id, slot_start, idempotency_key)
    Note over RPC: Single Atomic DB Transaction
    RPC->>RPC: Verify auth, active role, auth.users email confirmed
    RPC->>RPC: Lock doctors row FOR UPDATE (global lock order)
    RPC->>RPC: Check scoped (booked_by, idempotency_key) + fingerprint
    RPC->>RPC: Assert doctor status='active' & accepts_bookings=true
    RPC->>RPC: Assert slot fits schedule (hospital TZ) & min lead time
    RPC->>RPC: Assert no unavailability/holiday & blocked_range constraint passes
    RPC->>RPC: Insert appointment (status = 'confirmed')
    RPC->>RPC: Insert appointment_events (confirmed)
    RPC->>OUT: Insert confirmation (now) + 24h reminder (if eligible)
    RPC->>RPC: Insert audit_logs
    RPC-->>FE: 200 OK (CONFIRMED + appointment_code)
    FE-->>U: Show confirmation summary

    Note over W,R: Asynchronous — failure never invalidates appointment
    W->>OUT: Poll due pending rows (SKIP LOCKED + lock_token)
    W->>R: Send email (with Idempotency-Key)
    R-->>W: Accepted / Message ID
    W->>OUT: Monotonic update -> 'sent' (matching lock_token)
```

### Handling Concurrent Double Bookings

1. Two patients click **10:00 AM** with Dr. Sharma at the same instant.
2. Both reach `book_appointment(...)`.
3. Following the **global lock hierarchy** (`ADR-02`: `doctors` sorted by `id ASC` → `appointments` sorted by `id ASC` → `notifications`), `SELECT ... FROM doctors WHERE id = p_doctor_id FOR UPDATE` serializes the two transactions for Dr. Sharma only (other doctors are unaffected).
4. Transaction A checks scoped `(booked_by, idempotency_key)` + `request_fingerprint` (`ADR-13`), validates availability, inserts the `confirmed` row (including `blocked_range`), appends `appointment_events` (`confirmed`), queues emails, and commits.
5. Transaction B acquires the lock, detects the conflict (or hits the `btree_gist` exclusion constraint `23P01` as a belt-and-suspenders safeguard), rolls back cleanly with **zero orphaned rows or emails**, and calls `get_alternative_slots(...)` to return `SLOT_UNAVAILABLE` with nearest open alternatives.

### Slot Validation Rules

- **Minimum advance booking:** **1 hour (60 minutes)** (`hospital_settings.min_booking_lead_minutes`, *pending sign-off*).
- **Maximum advance booking:** **30 days** default, Admin-configurable (`hospital_settings.max_booking_horizon_days`, *pending sign-off*).
- **Operating hours:** **Monday–Saturday, 09:00–18:00** (`Asia/Kolkata`); **Sunday and hospital holidays closed**.
- **Slot grid:** Admin-configurable, initially **15 minutes** (`hospital_settings.slot_grid_minutes`).
- **Patient reschedule cap:** Maximum **2 patient-initiated reschedules across the entire original appointment chain** (`original_appointment_id`, e.g., `A → B → C`).
- **Operational transitions:** Help Desk manually marks `checked_in`. Doctor manually marks `in_consultation`, `completed`, and `no_show`.
- **Doctor leave & replacement workflow:** Generates patient notifications + Admin `resolution_tasks`. Alternative doctors suggested by **specialization, availability, and appointment duration** → Admin confirms proposed replacement → **patient must accept** → if rejected, Help Desk/Admin manually assists.
- **History:** Patients and doctors view their respective appointment histories indefinitely, subject to approved retention policy.
- Slot must be evaluated in the **hospital timezone (`Asia/Kolkata`, `AS-01`)** via `AT TIME ZONE` — never the database server's default timezone.
- **Independent Overlap & Buffer Rules (`C-04` — User-preferred proposal, pending hospital/client sign-off):**
  1. **Doctor overlap (includes buffer):** One doctor cannot hold overlapping appointments; buffer is included via trigger-maintained `blocked_range = [slot_start, slot_end + buffer_minutes_snapshot)` enforced on **every DB write path**. Default buffer is **10 minutes** (Admin-configurable, preferred initial value *pending hospital approval*). *Example: Doctor A's 10:00–10:30 appointment blocks Doctor A until 10:40.*
  2. **Patient overlap (independent of primary account holder):** One `patient_id` cannot hold overlapping confirmed appointments **even across different doctors** (`tstzrange(slot_start, slot_end, '[)')`). Dependents have distinct `patient_id`s and are checked independently.
  3. **Different doctors:** Different doctors may consult different patients simultaneously — one doctor's appointment or buffer **never** blocks another doctor's availability.
  4. **Active unavailability/holidays:** Must not overlap any active `doctor_unavailability` row (`cancelled_at IS NULL`, `doctor_id = target` OR `doctor_id IS NULL` for hospital holiday).

---

## 4. Cancellation Workflow

1. Caller invokes `cancel_appointment(appointment_id, reason)`.
2. Inside one transaction:
   - Fetch `old.doctor_id`, lock `doctors` row first, then lock `appointments` row `FOR UPDATE` (consistent global lock order — `ADR-02`).
   - Verify caller is owning patient / permitted dependent (**up to 6 hours before appointment** — Decision 8; **waived if `requires_reassignment = true`**), `receptionist`, or `admin`. Within 6 hours, Admin or Help Desk handles cancellations. *(Doctors may not cancel directly; pending Q21.)*
   - Verify current status is `confirmed` (or `checked_in` for `receptionist`/`admin` with required reason).
   - Set `status = 'cancelled'`, `cancelled_at = now()`, `cancelled_by = auth.uid()`, `cancelled_by_role`, `cancellation_reason`, and `reassignment_resolved_at = now()` if previously flagged.
   - **Suppress reminders:** Update `notifications` rows where `appointment_id = target AND status = 'pending' AND template_key LIKE '%reminder%'` to `status = 'cancelled'`.
   - Append `appointment_events` (`cancelled`).
   - Enqueue `appointment_cancelled` confirmation email in `notifications`.
   - Append `audit_logs`.
3. Doctor's time slot is immediately free for new bookings because `cancelled` is outside the exclusion constraint's `WHERE` predicate.

---

## 5. Rescheduling Workflow (History-Preserving)

MediFlow **never overwrites** `slot_start` / `slot_end` on an existing appointment row (`ADR-05`).

1. Caller invokes `reschedule_appointment(old_appointment_id, new_slot_start, new_doctor_id?, reason?, idempotency_key?)`.
2. Inside one transaction:
   - Fetch `old.doctor_id` (unlocked read), lock **both** `old.doctor_id` and `target_doctor_id` in **`id ASC` order**, then lock the old `appointments` row (prevents `appt → doctor` vs. `doctor → appt` deadlock with `deactivate_doctor`!). Re-verify `old.doctor_id` has not changed under the lock.
   - Verify caller role/ownership, **6-hour patient cutoff window**, and **maximum 2 patient-initiated reschedules** (`patient_reschedule_count < 2` — Decision 8; **waived when `requires_reassignment = true`**, and staff/admin/deactivation reschedules do NOT increment the patient quota). Within 6 hours, Admin or Help Desk handles reschedules. *(Whether the 2-reschedule cap accumulates across multi-hop chains remains pending final confirmation.)*
   - Validate the **target (new)** doctor is `active` & `accepts_bookings = true` — **do NOT reject if the *old* doctor is `deactivated`**, so patients and Help Desk can move off deactivated doctors!
   - Validate new slot passes all booking rules (including buffer snapshot `ADR-10`).
   - **Update old appointment to `status = 'rescheduled'` FIRST** (frees old slot inside the transaction so overlapping self-reschedules like `10:00–10:20 → 10:10–10:30` succeed cleanly!). Set `reassignment_resolved_at = now()` if previously flagged.
   - Insert new appointment with `status = 'confirmed'`, `rescheduled_from_id = old.id`.
   - Update old appointment `rescheduled_to_id = new.id`.
   - Cancel pending reminder notifications belonging to the **old** appointment.
   - Insert `appointment_events` on old (`rescheduled`) and new (`confirmed`, plus `reassignment_resolved` if applicable).
   - Enqueue `appointment_rescheduled` email (showing old → new time) + conditional 24h reminder for the **new** appointment.
   - Append `audit_logs`.
3. If the new slot fails validation or conflicts concurrently, the **entire transaction rolls back** — the patient keeps their original `confirmed` appointment safely intact!

---

## 6. Alternative Available Time Suggestions

`get_alternative_slots(doctor_id, target_start, limit, include_same_dept)` powers three UX moments:

1. **Booking collision recovery** when a slot is taken mid-checkout.
2. **Patient rescheduling** when preferred date/time is full.
3. **Doctor leave / deactivation recovery** for Help Desk assisting affected patients.

Ranking heuristic:
1. Same doctor, earliest slots **on the same day** after `target_start`.
2. Same doctor, nearest slots within the next 7 days.
3. *(If requested)* Active doctors in the **same department** within ±1 day of `target_start`.

---

## 7. Doctor Deactivation, Leave, Holiday & Schedule Change Impact Handling

- **Deactivation (`deactivate_doctor`):**
  1. Immediately sets `status = 'deactivated'`, `accepts_bookings = false`, records `deactivated_at`, `deactivated_by`, `deactivation_reason`.
  2. Any in-flight or new booking attempt targeting this doctor fails immediately with `DOCTOR_UNAVAILABLE`.
  3. Existing future `confirmed` appointments are **never deleted or silently cancelled**. They are updated with `requires_reassignment = true` and given a `reassignment_flagged` event.
  4. Patients and Help Desk can immediately **reschedule off the deactivated doctor** (cutoff waived) or cancel; the new linked appointment clears the active reassignment queue while preserving `requires_reassignment = true` + `reassignment_resolved_at` on the superseded row for audit history.
  5. An Admin/Help Desk summary alert lists all impacted appointments.
- **Unavailability / Leave / Hospital Holiday Added (`doctor_unavailability`):**
  1. New overlapping bookings are immediately blocked (`doctor_id = target` **or** `doctor_id IS NULL` for hospital-wide holidays).
  2. Existing future `confirmed` appointments intersecting the leave window — **or across all doctors for a hospital-wide holiday** — are flagged `requires_reassignment = true` with `reassignment_flagged` events.
  3. Historical leave/holiday records are soft-cancelled (`cancelled_at`), never hard-deleted.
- **Recurring Schedule Edited or Deactivated (`doctor_schedules` — `C-05` proposed direction):**
  1. Post-approval, approved doctors may independently adjust working days, timings, breaks, and offered durations (`15 / 30 / 60 min`) — **validated against central hospital operating hours** (Decisions 5, 6, 11).
  2. Inside one transaction (locking `doctors` row `FOR UPDATE`), validate the proposed change against all existing future `confirmed` (and active) appointments. **If any conflict exists, BLOCK the schedule change** until affected appointments are resolved by Help Desk/Admin or rescheduled/cancelled. Never silently invalidate `confirmed` bookings.

*(Note: Auto-cancellation is NOT preferred — Decision 9 prefers preserving `confirmed` appointments and having Admin/Help Desk reschedule with another suitable doctor or cancel; payment refunds apply only if payment features are added later. Pending hospital/client sign-off.)*
