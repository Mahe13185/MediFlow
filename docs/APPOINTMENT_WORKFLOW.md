# MediFlow — Appointment Workflow & Booking Engine

## 1. Core Business Rule

> **Automatic Confirmation:** Normal appointments are automatically set to **`confirmed`** immediately after server-side validation and atomic database slot reservation. They do **not** require manual administrator approval.

---

## 2. Appointment State Machine

```mermaid
stateDiagram-v2
    [*] --> confirmed : book_appointment() [atomic reservation]
    confirmed --> rescheduled : reschedule_appointment() [creates linked confirmed row]
    confirmed --> cancelled : cancel_appointment()
    confirmed --> checked_in : check-in [optional Q10]
    confirmed --> no_show : missed visit [optional Q10]
    checked_in --> in_consultation : start visit [optional Q10]
    in_consultation --> completed : finish visit [optional Q10]
    confirmed --> completed : direct completion [if check-in disabled]
    rescheduled --> [*]
    cancelled --> [*]
    completed --> [*]
    no_show --> [*]
```

| Status | Terminal? | Blocks Doctor Slot? | Receives 24h Reminder? |
| --- | :---: | :---: | :---: |
| `confirmed` | No | **Yes** | **Yes** (if start > 24h from booking) |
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
    RPC->>RPC: Verify auth, active role, email verified
    RPC->>RPC: Check idempotency_key (return existing if replay)
    RPC->>RPC: Lock doctors row FOR UPDATE
    RPC->>RPC: Assert doctor status='active' & accepts_bookings=true
    RPC->>RPC: Assert slot fits active doctor_schedules & min lead time
    RPC->>RPC: Assert no doctor_unavailability / hospital holiday
    RPC->>RPC: Assert no buffer conflict & exclusion constraint passes
    RPC->>RPC: Insert appointment (status = 'confirmed')
    RPC->>RPC: Insert appointment_events (created, confirmed)
    RPC->>OUT: Insert confirmation (now) + 24h reminder (if eligible)
    RPC->>RPC: Insert audit_logs
    RPC-->>FE: 200 OK (CONFIRMED + appointment_code)
    FE-->>U: Show confirmation summary

    Note over W,R: Asynchronous — failure never invalidates appointment
    W->>OUT: Poll due pending rows (FOR UPDATE SKIP LOCKED)
    W->>R: Send email (with Idempotency-Key)
    R-->>W: Accepted / Message ID
    W->>OUT: Update status = 'sent'
```

### Handling Concurrent Double Bookings

1. Two patients click **10:00 AM** with Dr. Sharma at the same instant.
2. Both reach `book_appointment(...)`.
3. `SELECT ... FROM doctors WHERE id = p_doctor_id FOR UPDATE` serializes the two transactions for Dr. Sharma only (other doctors are unaffected).
4. Transaction A validates availability, inserts the `confirmed` row, queues emails, and commits.
5. Transaction B acquires the lock, detects the conflict (or hits the `btree_gist` exclusion constraint `23P01` as a belt-and-suspenders safeguard), rolls back cleanly with **zero orphaned rows or emails**, and calls `get_alternative_slots(...)` to return `SLOT_UNAVAILABLE` with nearest open alternatives.

### Slot Validation Rules

- Slot must start in the future and satisfy hospital `min_booking_lead_time` (e.g., 60 min — configurable once confirmed).
- Slot must not exceed `max_booking_horizon` (e.g., 60 days — configurable once confirmed).
- Slot must align strictly to the doctor's active `doctor_schedules` window and `slot_duration_minutes` (prevents arbitrary malformed timestamps like `10:07:23`).
- Slot (plus `buffer_minutes` if > 0) must not overlap any `doctor_unavailability` row (`doctor_id = target` OR `doctor_id IS NULL` for hospital holiday) or any blocking `appointments` row.
- Patient must not have an overlapping active `confirmed` appointment.

---

## 4. Cancellation Workflow

1. Caller invokes `cancel_appointment(appointment_id, reason)`.
2. Inside one transaction:
   - Lock the appointment row `FOR UPDATE`.
   - Verify caller is owning patient (within cancellation cutoff window), `receptionist`, or `admin`.
   - Verify current status is `confirmed` (staff/admin may handle edge cases if permitted).
   - Set `status = 'cancelled'`, `cancelled_at = now()`, `cancelled_by = auth.uid()`, `cancelled_by_role`, `cancellation_reason`.
   - **Suppress reminders:** Update `notifications` rows where `appointment_id = target AND status = 'pending' AND template_key LIKE '%reminder%'` to `status = 'cancelled'`.
   - Append `appointment_events` (`cancelled`).
   - Enqueue `appointment_cancelled` confirmation email in `notifications`.
   - Append `audit_logs`.
3. Doctor's time slot is immediately free for new bookings because `cancelled` is outside the exclusion constraint's `WHERE` predicate.

---

## 5. Rescheduling Workflow (History-Preserving)

MediFlow **never overwrites** `slot_start` / `slot_end` on an existing appointment row (ADR-05).

1. Caller invokes `reschedule_appointment(old_appointment_id, new_slot_start, new_doctor_id?, reason?, idempotency_key?)`.
2. Inside one transaction:
   - Lock old appointment row + target doctor row(s) in deterministic UUID order (prevents deadlocks!).
   - Verify caller role/ownership and cutoff window (policy pending Q8).
   - Validate target doctor is active & accepting bookings, and new slot passes all booking rules.
   - Mark old appointment `status = 'rescheduled'` (frees old slot immediately).
   - Insert new appointment with `status = 'confirmed'`, `rescheduled_from_id = old.id`.
   - Update old appointment `rescheduled_to_id = new.id`.
   - Cancel pending reminder notifications belonging to the **old** appointment.
   - Insert `appointment_events` on **both** old (`rescheduled`) and new (`created`, `confirmed`).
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

## 7. Doctor Deactivation & Leave Impact Handling

- **Deactivation (`deactivate_doctor`):**
  1. Immediately sets `status = 'deactivated'`, `accepts_bookings = false`, records `deactivated_at`, `deactivated_by`, `deactivation_reason`.
  2. Any in-flight or new booking attempt fails immediately with `DOCTOR_UNAVAILABLE`.
  3. Existing future `confirmed` appointments are **never deleted or silently cancelled**. They are updated with `requires_reassignment = true` and given a `reassignment_flagged` event.
  4. An Admin/Help Desk summary alert lists all impacted appointments so staff can contact patients, offer alternatives (different doctor in same department or refund/cancel policy), reschedule, or cancel with proper email notice.
- **Unavailability / Leave Added (`doctor_unavailability`):**
  1. New overlapping bookings are immediately blocked.
  2. Existing future `confirmed` appointments intersecting the leave window are flagged `requires_reassignment = true` so Help Desk resolves them proactively.

*(Note: Auto-cancellation vs manual Help Desk reassignment is pending final confirmation in Client Question Q9.)*
