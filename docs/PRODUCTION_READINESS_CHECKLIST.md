# MediFlow — Production Readiness Checklist

Statuses strictly use: **Complete**, **Incomplete**, **Requires hospital approval**, **Requires legal approval**, or **Requires infrastructure/provider configuration**.

| Area | Item | Status | Notes |
| --- | --- | --- | --- |
| **Database** | Versioned forward-only migrations `000001`–`000017` | **Complete** | Verified clean `supabase db reset` locally |
| **Database** | Concurrency & exclusion constraints (doctor buffer + patient overlap) | **Complete** | Tested via SQL & multi-session scripts |
| **Database** | `ENABLE` + `FORCE RLS` across all 18 `public` tables | **Complete** | Verified live in `pg_class` |
| **Database** | All 80 `SECURITY DEFINER` functions enforce `search_path = ""` | **Complete** | Zero violations |
| **Auth** | Patient registration, verification, password reset, session lifecycle | **Complete** | Playwright + Mailpit verified locally |
| **Auth** | MFA enforcement for Admin & Help Desk staff | **Requires infrastructure/provider configuration** | Enable & test TOTP policy in staging/prod |
| **Auth** | Signup/login IP rate limiting & CAPTCHA | **Requires infrastructure/provider configuration** | Configure WAF/Auth bot protection |
| **Documents** | Private `patient-documents` bucket + zero `storage.objects` policies | **Complete** | Verified via HTTP `D4` test |
| **Documents** | Magic-byte, MIME, size validation & 60s audited signed URLs | **Complete** | Tested locally via HTTP & SQL suites |
| **Documents** | Malware / virus / active-content scanning | **Incomplete** | Required before real patient documents |
| **Notifications** | Outbox, fencing tokens, backoff retries, Svix webhook verification | **Complete** | Verified locally against mock Resend |
| **Notifications** | Resend verified domain (`SPF`, `DKIM`, `DMARC`) & Vault secrets | **Requires infrastructure/provider configuration** | Not yet configured for production domain |
| **Edge Functions** | Origin-allowlisted CORS (`_shared/cors.ts`) | **Complete** | Fixed wildcard `*` in Phase 12 |
| **Edge Functions** | Deploy Edge Functions to staging & production projects | **Requires infrastructure/provider configuration** | Zero remote deployments performed |
| **Hosting / Web** | Code-split Vite production build (`0` chunk warnings) & hidden sourcemaps | **Complete** | Entry chunk ~80 kB |
| **Hosting / Web** | HTTP CSP, HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` | **Requires infrastructure/provider configuration** | Apply at CDN / hosting edge |
| **Dependencies** | Zero production vulnerabilities (`npm audit --omit=dev`) | **Complete** | `0` vulnerabilities |
| **Dependencies** | Upgrade dev-only `vitest@4` / `jsdom@29` (5 dev advisories) | **Incomplete** | Separate non-destructive tooling PR |
| **Backups** | Local synthetic PostgreSQL dump & restore drill | **Complete** | See `BACKUP_AND_RESTORE.md` |
| **Backups** | Production PITR & encrypted off-project Storage replication | **Requires infrastructure/provider configuration** | Verify in staging before go-live |
| **Observability** | Error telemetry (PHI-scrubbed), uptime & queue-failure alerting | **Incomplete** | Wire before staging UAT sign-off |
| **Governance** | Formal sign-off on all 49 product decisions (`CLIENT_DECISION_REGISTER.md`) | **Requires hospital approval** | Currently user-preferred proposals |
| **Governance** | Doctor credential verification SOP & hospital operational ownership | **Requires hospital approval** | Pending management SOP |
| **Governance** | Patient identity verification & account reactivation SOP | **Requires hospital approval** | Pending management SOP |
| **Governance** | Proposed RPO (15 min DB / 24 h Storage) & RTO (2 h) targets | **Requires hospital approval** | Proposal only |
| **Legal / Privacy** | DPDP Act 2023 privacy notice, consent wording & versioning | **Requires legal approval** | Do not fabricate wording |
| **Legal / Privacy** | Data retention & deletion durations | **Requires legal approval** | No auto-deletion configured |
| **Legal / Privacy** | Minor-to-adult dependent legal age transition (`C-03`) & guardian consent | **Requires legal approval** | Hook exists; policy pending |
| **Legal / Privacy** | Grievance Officer contact details & breach notification SLAs | **Requires legal approval** | Required prior to real patient data |
| **Legal / Privacy** | Medical-document Help Desk access policy (`C-02`) legal sign-off | **Requires legal approval** | Audited in MVP; reason prompt deferred |
| **QA** | External penetration test & manual WCAG 2.1 AA screen-reader audit | **Incomplete** | Required before live hospital launch |
