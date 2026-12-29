# MediFlow — Incident Response & Breach Readiness Runbook

> **Note:** Exact statutory breach-notification timelines and legal contacts (e.g., DPDP Board / Data Principals / Grievance Officer) must be finalized by hospital legal counsel before production go-live.

---

## 1. Severity Levels

| Level | Example | Immediate Action |
| --- | --- | --- |
| **SEV-1 (Critical)** | Suspected unauthorized PHI exposure, leaked `service_role` key, active exploit | Contain immediately, rotate secrets, suspend affected accounts, notify hospital leadership & legal counsel |
| **SEV-2 (High)** | Double-booking anomaly, failed `pg_cron` dispatch backlog, webhook forgery spikes | Pause affected worker if needed, preserve logs, mitigate and verify data integrity |
| **SEV-3 (Medium/Low)** | Transient Resend outage, single failed email, UI defect | Monitor retry queue / file bug fix via standard release process |

---

## 2. Containment Playbook

1. **Compromised User Account:**
   - Set `profiles.is_active = false` and ban the user in Supabase Auth.
   - *Reminder:* Previously issued 60-second document signed URLs remain usable until expiry.
2. **Compromised Secret (`service_role`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `CRON_DISPATCH_SECRET`):**
   - Rotate immediately in Supabase / Resend dashboards and update Vault entries.
   - Re-deploy Edge Functions if required.
   - Pause `mediflow_dispatch_notifications` cron job while rotating `CRON_DISPATCH_SECRET`.
3. **Suspected Unauthorized Document or Record Access:**
   - Do **not** alter or delete `public.audit_logs` or `public.appointment_events` (append-only forensic record).
   - Export relevant time-bounded audit log slices to secure legal/incident workspace.
   - Notify hospital Grievance Officer / DPO and legal counsel to assess statutory reporting requirements.
4. **Notification Storm / Provider Incident:**
   - Unschedule `mediflow_dispatch_notifications` in `cron.job`; existing bookings remain safely queued in `public.notifications`.
   - Inspect `/admin/notifications` after provider recovery and re-enable cron.

---

## 3. Post-Incident Review

Within 72 hours of closure:
- Document root cause, affected records (if any), timeline, and containment steps.
- Add automated regression tests (SQL/HTTP/Playwright) preventing recurrence.
- Update `FINAL_SECURITY_AUDIT.md` and `PRODUCTION_READINESS_CHECKLIST.md`.
