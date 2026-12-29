-- MediFlow Phase 8 — Notification Infrastructure
-- Reliable transactional outbox dispatch, fencing tokens, exponential backoff retries,
-- 24-hour reminder pre-send validation, Resend webhook deduplication & monotonic state machine,
-- Admin notification monitoring/retry RPCs, doctor new-booking & admin leave operational notices,
-- and pg_cron + pg_net safe scheduling hooks.
--
-- Forward-only migration: never edits 000001–000014.
-- All SECURITY DEFINER functions use SET search_path = '' and explicit schema qualification.
-- Zero secrets hardcoded here: cron reads Vault secrets dynamically at runtime.

-- =============================================================================
-- 1. Extend public.notifications schema and status constraints
-- =============================================================================
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_status_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_status_check CHECK (
    status IN (
      'pending',
      'processing',
      'retry_scheduled',
      'sent',
      'delivered',
      'delayed',
      'bounced',
      'complained',
      'failed',
      'permanently_failed',
      'cancelled'
    )
  );

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS lease_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS error_classification text CHECK (error_classification IN ('transient', 'permanent')),
  ADD COLUMN IF NOT EXISTS delivered_at timestamptz,
  ADD COLUMN IF NOT EXISTS failed_at timestamptz,
  ADD COLUMN IF NOT EXISTS provider_name text NOT NULL DEFAULT 'resend';

CREATE INDEX IF NOT EXISTS notifications_retry_poll_idx
  ON public.notifications (next_attempt_at, scheduled_for)
  WHERE status IN ('pending', 'retry_scheduled');

CREATE INDEX IF NOT EXISTS notifications_lease_expiry_idx
  ON public.notifications (lease_expires_at)
  WHERE status = 'processing';

-- =============================================================================
-- 2. Webhook event deduplication table (service_role write, Admin read-only)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.notification_webhook_events (
  event_id text PRIMARY KEY,
  provider_name text NOT NULL DEFAULT 'resend',
  provider_message_id text,
  event_type text NOT NULL,
  event_at timestamptz NOT NULL,
  applied boolean NOT NULL DEFAULT false,
  outcome text NOT NULL CHECK (
    outcome IN ('pending', 'applied', 'ignored_stale', 'ignored_event_type', 'unmatched_message')
  ),
  received_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS notification_webhook_events_msg_idx
  ON public.notification_webhook_events (provider_message_id)
  WHERE provider_message_id IS NOT NULL;

ALTER TABLE public.notification_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_webhook_events FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.notification_webhook_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.notification_webhook_events TO service_role;
GRANT SELECT ON TABLE public.notification_webhook_events TO authenticated;

DROP POLICY IF EXISTS notification_webhook_events_admin_select ON public.notification_webhook_events;
CREATE POLICY notification_webhook_events_admin_select
  ON public.notification_webhook_events
  FOR SELECT
  TO authenticated
  USING (COALESCE(private.is_admin(), false));

-- =============================================================================
-- 3. Monotonic status rank helper (prevents stale webhooks overwriting newer states)
-- =============================================================================
CREATE OR REPLACE FUNCTION private.notification_status_rank(p_status text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_status
    WHEN 'pending' THEN 10
    WHEN 'retry_scheduled' THEN 15
    WHEN 'processing' THEN 20
    WHEN 'sent' THEN 30
    WHEN 'delayed' THEN 35
    WHEN 'delivered' THEN 50
    WHEN 'bounced' THEN 60
    WHEN 'complained' THEN 70
    WHEN 'failed' THEN 80
    WHEN 'permanently_failed' THEN 90
    WHEN 'cancelled' THEN 100
    ELSE 0
  END;
$$;

REVOKE ALL ON FUNCTION private.notification_status_rank(text) FROM PUBLIC, anon, authenticated;

-- =============================================================================
-- 4. Worker claim RPC (FOR UPDATE SKIP LOCKED + expired lease recovery + fencing token)
--    Lock order: strictly notifications first; plain SELECT on appointments/doctors/patients
--    (never acquires FOR UPDATE on doctors/appointments) so it cannot deadlock booking RPCs.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.claim_pending_notifications(
  p_batch_size integer DEFAULT 10,
  p_lease_seconds integer DEFAULT 300
)
RETURNS TABLE (
  id uuid,
  idempotency_key text,
  template_key text,
  recipient_email text,
  patient_id uuid,
  appointment_id uuid,
  payload jsonb,
  scheduled_for timestamptz,
  attempt_count integer,
  max_attempts integer,
  lock_token uuid,
  lease_expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_batch integer := LEAST(GREATEST(COALESCE(p_batch_size, 10), 1), 50);
  v_lease integer := LEAST(GREATEST(COALESCE(p_lease_seconds, 300), 30), 1800);
  v_now timestamptz := pg_catalog.now();
  v_rec public.notifications%ROWTYPE;
  v_appt_status text;
  v_appt_code text;
  v_appt_start timestamptz;
  v_appt_duration integer;
  v_pat_email text;
  v_doc_name text;
  v_dept_name text;
  v_tz text := 'Asia/Kolkata';
  v_token uuid;
  v_expires timestamptz;
  v_enriched jsonb;
  v_final_email text;
BEGIN
  SELECT COALESCE(hs.timezone, 'Asia/Kolkata') INTO v_tz
  FROM public.hospital_settings AS hs
  WHERE hs.id = 1;

  -- Step A: Recover expired processing leases (worker crash protection)
  UPDATE public.notifications AS n
  SET
    status = CASE
      WHEN n.attempt_count >= n.max_attempts THEN 'permanently_failed'
      ELSE 'retry_scheduled'
    END,
    error_classification = CASE
      WHEN n.attempt_count >= n.max_attempts THEN 'transient'
      ELSE n.error_classification
    END,
    failed_at = CASE
      WHEN n.attempt_count >= n.max_attempts THEN v_now
      ELSE n.failed_at
    END,
    next_attempt_at = CASE
      WHEN n.attempt_count >= n.max_attempts THEN n.next_attempt_at
      ELSE v_now
    END,
    last_error = 'Recovered expired worker processing lease.',
    lock_token = NULL,
    locked_at = NULL,
    lease_expires_at = NULL
  WHERE n.status = 'processing'
    AND COALESCE(n.lease_expires_at, n.locked_at + interval '5 minutes') < v_now;

  -- Step B: Claim due rows safely using FOR UPDATE SKIP LOCKED
  FOR v_rec IN
    SELECT n.*
    FROM public.notifications AS n
    WHERE n.status IN ('pending', 'retry_scheduled')
      AND n.scheduled_for <= v_now
      AND n.next_attempt_at <= v_now
      AND n.attempt_count < n.max_attempts
    ORDER BY n.scheduled_for ASC, n.created_at ASC, n.id ASC
    LIMIT v_batch
    FOR UPDATE SKIP LOCKED
  LOOP
    v_enriched := COALESCE(v_rec.payload, '{}'::jsonb)
      || pg_catalog.jsonb_build_object('timezone', v_tz);
    v_final_email := pg_catalog.lower(pg_catalog.btrim(v_rec.recipient_email));

    -- Step C: Live validation & safe scheduling enrichment for appointment-linked emails
    IF v_rec.appointment_id IS NOT NULL THEN
      SELECT
        a.status,
        a.appointment_code,
        a.slot_start,
        a.duration_minutes,
        pt.email,
        dpr.full_name,
        dept.name
      INTO
        v_appt_status,
        v_appt_code,
        v_appt_start,
        v_appt_duration,
        v_pat_email,
        v_doc_name,
        v_dept_name
      FROM public.appointments AS a
      JOIN public.patients AS pt ON pt.id = a.patient_id
      JOIN public.doctors AS d ON d.id = a.doctor_id
      JOIN public.profiles AS dpr ON dpr.id = d.profile_id
      JOIN public.departments AS dept ON dept.id = a.department_id
      WHERE a.id = v_rec.appointment_id;

      IF v_rec.template_key = 'appointment_reminder_24h' THEN
        IF NOT FOUND OR v_appt_status IS DISTINCT FROM 'confirmed' THEN
          UPDATE public.notifications AS n
          SET
            status = 'cancelled',
            last_error = 'appointment_no_longer_confirmed',
            lock_token = NULL,
            locked_at = NULL,
            lease_expires_at = NULL
          WHERE n.id = v_rec.id;
          CONTINUE;
        END IF;

        IF v_appt_start <= v_now THEN
          UPDATE public.notifications AS n
          SET
            status = 'cancelled',
            last_error = 'appointment_time_passed',
            lock_token = NULL,
            locked_at = NULL,
            lease_expires_at = NULL
          WHERE n.id = v_rec.id;
          CONTINUE;
        END IF;

        IF v_pat_email IS NULL OR pg_catalog.btrim(v_pat_email) = '' THEN
          UPDATE public.notifications AS n
          SET
            status = 'cancelled',
            last_error = 'recipient_email_removed',
            lock_token = NULL,
            locked_at = NULL,
            lease_expires_at = NULL
          WHERE n.id = v_rec.id;
          CONTINUE;
        END IF;

        v_final_email := pg_catalog.lower(pg_catalog.btrim(v_pat_email));
        v_enriched := v_enriched || pg_catalog.jsonb_build_object(
          'appointment_code', v_appt_code,
          'slot_start', v_appt_start,
          'duration_minutes', v_appt_duration,
          'doctor_name', v_doc_name,
          'department_name', v_dept_name
        );
      ELSIF FOUND THEN
        -- Non-reminder appointment email: attach non-PHI scheduling details when missing
        v_enriched := v_enriched || pg_catalog.jsonb_strip_nulls(
          pg_catalog.jsonb_build_object(
            'appointment_code', COALESCE(v_enriched ->> 'appointment_code', v_appt_code),
            'doctor_name', COALESCE(v_enriched ->> 'doctor_name', v_doc_name),
            'department_name', COALESCE(v_enriched ->> 'department_name', v_dept_name),
            'duration_minutes', COALESCE((v_enriched ->> 'duration_minutes')::integer, v_appt_duration)
          )
        );
      END IF;
    END IF;

    v_token := pg_catalog.gen_random_uuid();
    v_expires := v_now + pg_catalog.make_interval(secs => v_lease);

    UPDATE public.notifications AS n
    SET
      status = 'processing',
      recipient_email = v_final_email,
      lock_token = v_token,
      locked_at = v_now,
      lease_expires_at = v_expires,
      attempt_count = n.attempt_count + 1
    WHERE n.id = v_rec.id;

    id := v_rec.id;
    idempotency_key := v_rec.idempotency_key;
    template_key := v_rec.template_key;
    recipient_email := v_final_email;
    patient_id := v_rec.patient_id;
    appointment_id := v_rec.appointment_id;
    payload := v_enriched;
    scheduled_for := v_rec.scheduled_for;
    attempt_count := v_rec.attempt_count + 1;
    max_attempts := v_rec.max_attempts;
    lock_token := v_token;
    lease_expires_at := v_expires;
    RETURN NEXT;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_pending_notifications(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_pending_notifications(integer, integer) TO service_role;

-- =============================================================================
-- 5. Pre-send double-check RPC (closes race between claim and HTTP dispatch)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.recheck_notification_before_send(
  p_id uuid,
  p_lock_token uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rec public.notifications%ROWTYPE;
  v_appt_status text;
  v_appt_start timestamptz;
BEGIN
  IF p_id IS NULL OR p_lock_token IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('send', false, 'reason', 'invalid_arguments');
  END IF;

  SELECT * INTO v_rec
  FROM public.notifications
  WHERE id = p_id
    AND lock_token = p_lock_token
    AND status = 'processing'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('send', false, 'reason', 'stale_or_missing_lock');
  END IF;

  IF v_rec.template_key = 'appointment_reminder_24h' AND v_rec.appointment_id IS NOT NULL THEN
    SELECT a.status, a.slot_start
    INTO v_appt_status, v_appt_start
    FROM public.appointments AS a
    WHERE a.id = v_rec.appointment_id;

    IF NOT FOUND OR v_appt_status IS DISTINCT FROM 'confirmed' THEN
      UPDATE public.notifications
      SET
        status = 'cancelled',
        last_error = 'appointment_no_longer_confirmed',
        lock_token = NULL,
        locked_at = NULL,
        lease_expires_at = NULL
      WHERE id = p_id AND lock_token = p_lock_token;

      RETURN pg_catalog.jsonb_build_object('send', false, 'reason', 'appointment_no_longer_confirmed');
    END IF;

    IF v_appt_start <= pg_catalog.now() THEN
      UPDATE public.notifications
      SET
        status = 'cancelled',
        last_error = 'appointment_time_passed',
        lock_token = NULL,
        locked_at = NULL,
        lease_expires_at = NULL
      WHERE id = p_id AND lock_token = p_lock_token;

      RETURN pg_catalog.jsonb_build_object('send', false, 'reason', 'appointment_time_passed');
    END IF;
  END IF;

  RETURN pg_catalog.jsonb_build_object('send', true);
END;
$$;

REVOKE ALL ON FUNCTION public.recheck_notification_before_send(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recheck_notification_before_send(uuid, uuid) TO service_role;

-- =============================================================================
-- 6. Mark sent / failed RPCs (fenced strictly by lock_token)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.mark_notification_sent(
  p_id uuid,
  p_lock_token uuid,
  p_provider_message_id text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated integer;
  v_msg_id text := NULLIF(pg_catalog.btrim(p_provider_message_id), '');
BEGIN
  IF p_id IS NULL OR p_lock_token IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.notifications
  SET
    status = 'sent',
    sent_at = COALESCE(sent_at, pg_catalog.now()),
    provider_message_id = COALESCE(v_msg_id, provider_message_id),
    last_error = NULL,
    error_classification = NULL,
    lock_token = NULL,
    locked_at = NULL,
    lease_expires_at = NULL
  WHERE id = p_id
    AND lock_token = p_lock_token
    AND status = 'processing';

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_notification_sent(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_notification_sent(uuid, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.mark_notification_failed(
  p_id uuid,
  p_lock_token uuid,
  p_error text,
  p_is_permanent boolean DEFAULT false,
  p_backoff_seconds integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rec public.notifications%ROWTYPE;
  v_err text := pg_catalog.left(COALESCE(NULLIF(pg_catalog.btrim(p_error), ''), 'Delivery failed.'), 500);
  v_backoff integer;
  v_new_status text;
  v_next_at timestamptz;
BEGIN
  IF p_id IS NULL OR p_lock_token IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('updated', false, 'reason', 'invalid_arguments');
  END IF;

  SELECT * INTO v_rec
  FROM public.notifications
  WHERE id = p_id
    AND lock_token = p_lock_token
    AND status = 'processing'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('updated', false, 'reason', 'stale_lock_token');
  END IF;

  IF COALESCE(p_is_permanent, false) OR v_rec.attempt_count >= v_rec.max_attempts THEN
    v_new_status := 'permanently_failed';
    v_next_at := v_rec.next_attempt_at;

    UPDATE public.notifications
    SET
      status = v_new_status,
      error_classification = CASE WHEN COALESCE(p_is_permanent, false) THEN 'permanent' ELSE 'transient' END,
      last_error = v_err,
      failed_at = pg_catalog.now(),
      lock_token = NULL,
      locked_at = NULL,
      lease_expires_at = NULL
    WHERE id = p_id
      AND lock_token = p_lock_token;
  ELSE
    -- Exponential backoff: 2m -> 10m -> 30m -> 2h -> 6h
    v_backoff := COALESCE(
      GREATEST(p_backoff_seconds, 1),
      CASE v_rec.attempt_count
        WHEN 1 THEN 120
        WHEN 2 THEN 600
        WHEN 3 THEN 1800
        WHEN 4 THEN 7200
        ELSE 21600
      END
    );
    v_new_status := 'retry_scheduled';
    v_next_at := pg_catalog.now() + pg_catalog.make_interval(secs => v_backoff);

    UPDATE public.notifications
    SET
      status = v_new_status,
      error_classification = 'transient',
      last_error = v_err,
      next_attempt_at = v_next_at,
      lock_token = NULL,
      locked_at = NULL,
      lease_expires_at = NULL
    WHERE id = p_id
      AND lock_token = p_lock_token;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'updated', true,
    'status', v_new_status,
    'next_attempt_at', v_next_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.mark_notification_failed(uuid, uuid, text, boolean, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_notification_failed(uuid, uuid, text, boolean, integer) TO service_role;

-- =============================================================================
-- 7. Resend webhook event ingestion RPC (idempotent + monotonic state machine)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.apply_notification_webhook_event(
  p_event_id text,
  p_provider_message_id text,
  p_event_type text,
  p_event_at timestamptz,
  p_error text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event_id text := NULLIF(pg_catalog.btrim(p_event_id), '');
  v_msg_id text := NULLIF(pg_catalog.btrim(p_provider_message_id), '');
  v_type text := pg_catalog.lower(COALESCE(pg_catalog.btrim(p_event_type), ''));
  v_event_at timestamptz := COALESCE(p_event_at, pg_catalog.now());
  v_new_status text;
  v_inserted integer;
  v_notif public.notifications%ROWTYPE;
BEGIN
  IF v_event_id IS NULL OR v_msg_id IS NULL OR v_type = '' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: event_id, provider_message_id, and event_type are required.'
      USING ERRCODE = '22023';
  END IF;

  v_new_status := CASE v_type
    WHEN 'email.delivered' THEN 'delivered'
    WHEN 'email.delivery_delayed' THEN 'delayed'
    WHEN 'email.bounced' THEN 'bounced'
    WHEN 'email.complained' THEN 'complained'
    WHEN 'email.failed' THEN 'failed'
    ELSE NULL
  END;

  -- Idempotent deduplication by webhook event_id
  INSERT INTO public.notification_webhook_events (
    event_id, provider_name, provider_message_id, event_type, event_at, applied, outcome
  )
  VALUES (
    v_event_id, 'resend', v_msg_id, v_type, v_event_at, false,
    CASE WHEN v_new_status IS NULL THEN 'ignored_event_type' ELSE 'pending' END
  )
  ON CONFLICT (event_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN
    RETURN pg_catalog.jsonb_build_object('applied', false, 'outcome', 'duplicate');
  END IF;

  IF v_new_status IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('applied', false, 'outcome', 'ignored_event_type');
  END IF;

  SELECT * INTO v_notif
  FROM public.notifications
  WHERE provider_message_id = v_msg_id
  FOR UPDATE;

  IF NOT FOUND THEN
    UPDATE public.notification_webhook_events
    SET outcome = 'unmatched_message'
    WHERE event_id = v_event_id;

    RETURN pg_catalog.jsonb_build_object('applied', false, 'outcome', 'unmatched_message');
  END IF;

  -- Enforce strict monotonic status progression (prevents out-of-order / stale events)
  IF private.notification_status_rank(v_new_status) <= private.notification_status_rank(v_notif.status) THEN
    UPDATE public.notification_webhook_events
    SET outcome = 'ignored_stale'
    WHERE event_id = v_event_id;

    RETURN pg_catalog.jsonb_build_object(
      'applied', false,
      'outcome', 'ignored_stale',
      'current_status', v_notif.status
    );
  END IF;

  -- Also ignore events older than the latest recorded event when not recovering from delayed
  IF v_notif.last_provider_event_at IS NOT NULL
     AND v_event_at < v_notif.last_provider_event_at
     AND v_notif.status <> 'delayed' THEN
    UPDATE public.notification_webhook_events
    SET outcome = 'ignored_stale'
    WHERE event_id = v_event_id;

    RETURN pg_catalog.jsonb_build_object(
      'applied', false,
      'outcome', 'ignored_stale',
      'current_status', v_notif.status
    );
  END IF;

  UPDATE public.notifications
  SET
    status = v_new_status,
    delivered_at = CASE WHEN v_new_status = 'delivered' THEN COALESCE(delivered_at, v_event_at) ELSE delivered_at END,
    failed_at = CASE WHEN v_new_status IN ('bounced', 'complained', 'failed') THEN COALESCE(failed_at, v_event_at) ELSE failed_at END,
    error_classification = CASE WHEN v_new_status IN ('bounced', 'complained') THEN 'permanent' ELSE error_classification END,
    last_error = CASE
      WHEN v_new_status IN ('bounced', 'complained', 'failed', 'delayed')
        THEN pg_catalog.left(COALESCE(NULLIF(pg_catalog.btrim(p_error), ''), v_type), 500)
      ELSE last_error
    END,
    last_webhook_event_id = v_event_id,
    last_provider_event_at = GREATEST(COALESCE(last_provider_event_at, v_event_at), v_event_at),
    lock_token = NULL,
    locked_at = NULL,
    lease_expires_at = NULL
  WHERE id = v_notif.id;

  UPDATE public.notification_webhook_events
  SET applied = true, outcome = 'applied'
  WHERE event_id = v_event_id;

  RETURN pg_catalog.jsonb_build_object(
    'applied', true,
    'outcome', 'applied',
    'notification_id', v_notif.id,
    'status', v_new_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.apply_notification_webhook_event(text, text, text, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_notification_webhook_event(text, text, text, timestamptz, text) TO service_role;

-- =============================================================================
-- 8. Admin monitoring & audited manual retry RPCs
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_notification_summary_admin()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_counts jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT COALESCE(private.is_admin(), false) THEN
    RAISE EXCEPTION 'FORBIDDEN: Only active Admin staff may view notification metrics.' USING ERRCODE = '42501';
  END IF;

  SELECT pg_catalog.jsonb_build_object(
    'total', count(*),
    'pending', count(*) FILTER (WHERE status = 'pending'),
    'retry_scheduled', count(*) FILTER (WHERE status = 'retry_scheduled'),
    'processing', count(*) FILTER (WHERE status = 'processing'),
    'sent', count(*) FILTER (WHERE status = 'sent'),
    'delivered', count(*) FILTER (WHERE status = 'delivered'),
    'delayed', count(*) FILTER (WHERE status = 'delayed'),
    'bounced', count(*) FILTER (WHERE status = 'bounced'),
    'complained', count(*) FILTER (WHERE status = 'complained'),
    'failed', count(*) FILTER (WHERE status = 'failed'),
    'permanently_failed', count(*) FILTER (WHERE status = 'permanently_failed'),
    'cancelled', count(*) FILTER (WHERE status = 'cancelled')
  )
  INTO v_counts
  FROM public.notifications;

  RETURN v_counts;
END;
$$;

REVOKE ALL ON FUNCTION public.get_notification_summary_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_notification_summary_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.list_notifications_for_admin(
  p_status text DEFAULT NULL,
  p_limit integer DEFAULT 50
)
RETURNS TABLE (
  id uuid,
  template_key text,
  recipient_email text,
  status text,
  attempt_count integer,
  max_attempts integer,
  error_classification text,
  last_error text,
  provider_message_id text,
  scheduled_for timestamptz,
  next_attempt_at timestamptz,
  sent_at timestamptz,
  delivered_at timestamptz,
  failed_at timestamptz,
  appointment_id uuid,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
BEGIN
  IF auth.uid() IS NULL OR NOT COALESCE(private.is_admin(), false) THEN
    RAISE EXCEPTION 'FORBIDDEN: Only active Admin staff may list notifications.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    n.id,
    n.template_key,
    n.recipient_email,
    n.status,
    n.attempt_count,
    n.max_attempts,
    n.error_classification,
    n.last_error,
    n.provider_message_id,
    n.scheduled_for,
    n.next_attempt_at,
    n.sent_at,
    n.delivered_at,
    n.failed_at,
    n.appointment_id,
    n.created_at
  FROM public.notifications AS n
  WHERE (p_status IS NULL OR n.status = p_status)
  ORDER BY n.created_at DESC
  LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.list_notifications_for_admin(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_notifications_for_admin(text, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.retry_notification_admin(p_notification_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rec public.notifications%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT COALESCE(private.is_admin(), false) THEN
    RAISE EXCEPTION 'FORBIDDEN: Only active Admin staff may retry notifications.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_rec
  FROM public.notifications
  WHERE id = p_notification_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Notification not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_rec.status NOT IN ('failed', 'permanently_failed', 'bounced') THEN
    RAISE EXCEPTION 'INVALID_STATE: Only failed, permanently failed, or bounced notifications can be manually retried.'
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.notifications
  SET
    status = 'retry_scheduled',
    attempt_count = 0,
    next_attempt_at = pg_catalog.now(),
    last_error = NULL,
    error_classification = NULL,
    failed_at = NULL,
    lock_token = NULL,
    locked_at = NULL,
    lease_expires_at = NULL
  WHERE id = p_notification_id;

  PERFORM private.write_audit_log(
    v_uid, 'admin', 'notification.manual_retry', 'notification', p_notification_id, v_rec.patient_id,
    'Queued manual retry for notification ' || v_rec.template_key,
    pg_catalog.jsonb_build_object('previous_status', v_rec.status, 'template_key', v_rec.template_key)
  );

  RETURN pg_catalog.jsonb_build_object('id', p_notification_id, 'status', 'retry_scheduled');
END;
$$;

REVOKE ALL ON FUNCTION public.retry_notification_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.retry_notification_admin(uuid) TO authenticated;

-- =============================================================================
-- 9. Enhance book_appointment (add Doctor new-booking notice),
--    cancel_appointment (suppress retry_scheduled reminders + COALESCE guard),
--    reschedule_appointment (suppress retry_scheduled reminders),
--    and create_doctor_leave (add Admin leave-resolution notice)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.book_appointment(
  p_doctor_id uuid,
  p_slot_start timestamptz,
  p_duration_minutes integer,
  p_patient_id uuid,
  p_reason_for_visit text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := private.current_user_role();
  v_hs public.hospital_settings%ROWTYPE;
  v_doc public.doctors%ROWTYPE;
  v_pat public.patients%ROWTYPE;
  v_doc_email text;
  v_existing public.appointments%ROWTYPE;
  v_appt public.appointments%ROWTYPE;
  v_slot_end timestamptz;
  v_local_date date;
  v_local_start time;
  v_local_end time;
  v_dow smallint;
  v_fingerprint text;
  v_email_confirmed timestamptz;
  v_source text;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  IF v_role = 'patient' THEN
    SELECT u.email_confirmed_at INTO v_email_confirmed FROM auth.users AS u WHERE u.id = v_uid;
    IF v_email_confirmed IS NULL THEN
      RAISE EXCEPTION 'EMAIL_NOT_VERIFIED: Verify email before booking.' USING ERRCODE = '42501';
    END IF;
    IF NOT COALESCE(private.can_access_patient(p_patient_id, 'book'), false) THEN
      RAISE EXCEPTION 'FORBIDDEN: Not authorized to book for this patient.' USING ERRCODE = '42501';
    END IF;
    v_source := 'patient_portal';
  ELSIF v_role IN ('receptionist', 'admin') THEN
    v_source := CASE WHEN v_role = 'admin' THEN 'admin' ELSE 'helpdesk' END;
  ELSE
    RAISE EXCEPTION 'FORBIDDEN: Role cannot book appointments.' USING ERRCODE = '42501';
  END IF;

  -- Global lock hierarchy step 1: lock doctor row FOR UPDATE
  SELECT * INTO v_doc FROM public.doctors WHERE id = p_doctor_id FOR UPDATE;
  IF NOT FOUND OR v_doc.status <> 'active' OR NOT v_doc.accepts_bookings THEN
    RAISE EXCEPTION 'DOCTOR_UNAVAILABLE: Doctor is not accepting bookings.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_hs FROM public.hospital_settings WHERE id = 1;
  SELECT * INTO v_pat FROM public.patients WHERE id = p_patient_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Active patient record not found.' USING ERRCODE = 'P0002';
  END IF;

  v_fingerprint := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        p_doctor_id::text || '|' || p_patient_id::text || '|' || p_slot_start::text || '|' || p_duration_minutes::text,
        'UTF8'
      )
    ),
    'hex'
  );

  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.appointments
    WHERE booked_by = v_uid
      AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      IF v_existing.request_fingerprint IS DISTINCT FROM v_fingerprint THEN
        RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Key reused with different parameters.' USING ERRCODE = '23505';
      END IF;
      RETURN v_existing;
    END IF;
  END IF;

  IF NOT (p_duration_minutes = ANY(v_doc.offered_durations_minutes)) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Selected duration is not offered by this doctor.' USING ERRCODE = '22023';
  END IF;

  v_slot_end := p_slot_start + pg_catalog.make_interval(mins => p_duration_minutes);

  IF p_slot_start < pg_catalog.now() + pg_catalog.make_interval(mins => v_hs.min_booking_lead_minutes) THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Slot violates minimum advance booking lead time.' USING ERRCODE = 'P0001';
  END IF;

  IF p_slot_start > pg_catalog.now() + pg_catalog.make_interval(days => v_hs.max_booking_horizon_days) THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Slot exceeds maximum advance booking window.' USING ERRCODE = 'P0001';
  END IF;

  v_local_date := (p_slot_start AT TIME ZONE v_hs.timezone)::date;
  v_local_start := (p_slot_start AT TIME ZONE v_hs.timezone)::time;
  v_local_end := (v_slot_end AT TIME ZONE v_hs.timezone)::time;
  v_dow := EXTRACT(DOW FROM v_local_date)::smallint;

  IF NOT (v_dow = ANY(v_hs.open_days_of_week))
     OR v_local_start < v_hs.operating_start_time
     OR v_local_end > v_hs.operating_end_time
     OR ((v_slot_end AT TIME ZONE v_hs.timezone)::date <> v_local_date) THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Slot is outside hospital operating hours.' USING ERRCODE = 'P0001';
  END IF;

  IF (EXTRACT(EPOCH FROM (v_local_start - v_hs.operating_start_time))::integer % (v_hs.slot_grid_minutes * 60)) <> 0 THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Slot is not aligned to the appointment grid.' USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.doctor_schedules AS ds
    WHERE ds.doctor_id = p_doctor_id
      AND ds.is_active = true
      AND ds.day_of_week = v_dow
      AND ds.effective_from <= v_local_date
      AND (ds.effective_until IS NULL OR ds.effective_until >= v_local_date)
      AND ds.start_time <= v_local_start
      AND ds.end_time >= v_local_end
  ) THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Slot is outside doctor schedule.' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.doctor_unavailability AS du
    WHERE du.cancelled_at IS NULL
      AND (du.doctor_id = p_doctor_id OR du.doctor_id IS NULL)
      AND pg_catalog.tstzrange(du.starts_at, du.ends_at, '[)') && pg_catalog.tstzrange(p_slot_start, v_slot_end, '[)')
  ) THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Doctor or hospital is unavailable.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.appointments (
    patient_id,
    doctor_id,
    department_id,
    slot_start,
    slot_end,
    duration_minutes,
    buffer_minutes_snapshot,
    blocked_range,
    status,
    booking_source,
    reason_for_visit,
    booked_by,
    idempotency_key,
    request_fingerprint
  )
  VALUES (
    p_patient_id,
    p_doctor_id,
    v_doc.department_id,
    p_slot_start,
    v_slot_end,
    p_duration_minutes,
    v_doc.buffer_minutes,
    pg_catalog.tstzrange(p_slot_start, v_slot_end + pg_catalog.make_interval(mins => v_doc.buffer_minutes), '[)'),
    'confirmed',
    v_source,
    p_reason_for_visit,
    v_uid,
    p_idempotency_key,
    v_fingerprint
  )
  RETURNING * INTO v_appt;

  UPDATE public.appointments SET original_appointment_id = v_appt.id WHERE id = v_appt.id;
  v_appt.original_appointment_id := v_appt.id;

  INSERT INTO public.appointment_events (appointment_id, event_type, to_status, actor_id, actor_role)
  VALUES (v_appt.id, 'confirmed', 'confirmed', v_uid, v_role);

  -- Transactional outbox: patient confirmation + conditional 24h reminder
  IF v_pat.email IS NOT NULL THEN
    INSERT INTO public.notifications (
      idempotency_key, template_key, recipient_email, patient_id, appointment_id, payload, scheduled_for
    )
    VALUES (
      'appt:' || v_appt.id::text || ':confirmed',
      'appointment_confirmed',
      pg_catalog.lower(v_pat.email),
      v_pat.id,
      v_appt.id,
      pg_catalog.jsonb_build_object(
        'appointment_code', v_appt.appointment_code,
        'slot_start', v_appt.slot_start,
        'duration_minutes', v_appt.duration_minutes
      ),
      pg_catalog.now()
    )
    ON CONFLICT (idempotency_key) DO NOTHING;

    IF v_appt.slot_start > pg_catalog.now() + interval '24 hours' THEN
      INSERT INTO public.notifications (
        idempotency_key, template_key, recipient_email, patient_id, appointment_id, payload, scheduled_for
      )
      VALUES (
        'appt:' || v_appt.id::text || ':reminder_24h',
        'appointment_reminder_24h',
        pg_catalog.lower(v_pat.email),
        v_pat.id,
        v_appt.id,
        pg_catalog.jsonb_build_object(
          'appointment_code', v_appt.appointment_code,
          'slot_start', v_appt.slot_start,
          'duration_minutes', v_appt.duration_minutes
        ),
        v_appt.slot_start - interval '24 hours'
      )
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;
  END IF;

  -- Transactional outbox: doctor new-booking notice (zero PHI / no reason_for_visit)
  SELECT p.email INTO v_doc_email
  FROM public.profiles AS p
  WHERE p.id = v_doc.profile_id AND p.is_active = true;

  IF v_doc_email IS NOT NULL THEN
    INSERT INTO public.notifications (
      idempotency_key, template_key, recipient_email, recipient_profile_id, appointment_id, payload, scheduled_for
    )
    VALUES (
      'appt:' || v_appt.id::text || ':confirmed:doctor',
      'doctor_appointment_booked',
      pg_catalog.lower(v_doc_email),
      v_doc.profile_id,
      v_appt.id,
      pg_catalog.jsonb_build_object(
        'appointment_code', v_appt.appointment_code,
        'slot_start', v_appt.slot_start,
        'duration_minutes', v_appt.duration_minutes,
        'recipient_role', 'doctor'
      ),
      pg_catalog.now()
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  PERFORM private.write_audit_log(
    v_uid, v_role, 'appointment.booked', 'appointment', v_appt.id, v_pat.id,
    'Booked and auto-confirmed appointment ' || v_appt.appointment_code,
    pg_catalog.jsonb_build_object('doctor_id', p_doctor_id, 'slot_start', p_slot_start, 'duration_minutes', p_duration_minutes)
  );

  RETURN v_appt;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_appointment(
  p_appointment_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := private.current_user_role();
  v_hs public.hospital_settings%ROWTYPE;
  v_old_doc_id uuid;
  v_appt public.appointments%ROWTYPE;
  v_pat public.patients%ROWTYPE;
  v_doc_email text;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT doctor_id INTO v_old_doc_id FROM public.appointments WHERE id = p_appointment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Appointment not found.' USING ERRCODE = 'P0002';
  END IF;

  PERFORM 1 FROM public.doctors WHERE id = v_old_doc_id FOR UPDATE;
  SELECT * INTO v_appt FROM public.appointments WHERE id = p_appointment_id FOR UPDATE;
  SELECT * INTO v_hs FROM public.hospital_settings WHERE id = 1;
  SELECT * INTO v_pat FROM public.patients WHERE id = v_appt.patient_id;

  IF v_role = 'patient' THEN
    IF NOT COALESCE(private.can_access_patient(v_appt.patient_id, 'book'), false) THEN
      RAISE EXCEPTION 'FORBIDDEN: Not authorized to cancel this appointment.' USING ERRCODE = '42501';
    END IF;
    IF v_appt.status <> 'confirmed' THEN
      RAISE EXCEPTION 'INVALID_STATE_TRANSITION: Appointment cannot be cancelled in current state.' USING ERRCODE = 'P0001';
    END IF;
    IF NOT v_appt.requires_reassignment
       AND v_appt.slot_start < pg_catalog.now() + pg_catalog.make_interval(hours => v_hs.patient_change_cutoff_hours) THEN
      RAISE EXCEPTION 'CUTOFF_PASSED: Within 6-hour cutoff; contact Help Desk.' USING ERRCODE = 'P0001';
    END IF;
  ELSIF v_role IN ('receptionist', 'admin') THEN
    IF v_appt.status NOT IN ('confirmed', 'checked_in') THEN
      RAISE EXCEPTION 'INVALID_STATE_TRANSITION: Cannot cancel appointment in current state.' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    RAISE EXCEPTION 'FORBIDDEN: Role cannot cancel appointments directly.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.appointments
  SET
    status = 'cancelled',
    cancelled_at = pg_catalog.now(),
    cancelled_by = v_uid,
    cancelled_by_role = v_role,
    cancellation_reason = p_reason,
    reassignment_resolved_at = CASE WHEN requires_reassignment THEN pg_catalog.now() ELSE reassignment_resolved_at END
  WHERE id = v_appt.id
  RETURNING * INTO v_appt;

  -- Suppress pending AND retry_scheduled reminders inside the same transaction
  UPDATE public.notifications
  SET status = 'cancelled',
      last_error = 'appointment_cancelled',
      lock_token = NULL,
      locked_at = NULL,
      lease_expires_at = NULL
  WHERE appointment_id = v_appt.id
    AND status IN ('pending', 'retry_scheduled')
    AND template_key LIKE '%reminder%';

  INSERT INTO public.appointment_events (appointment_id, event_type, from_status, to_status, actor_id, actor_role, reason)
  VALUES (v_appt.id, 'cancelled', 'confirmed', 'cancelled', v_uid, v_role, p_reason);

  IF v_pat.email IS NOT NULL THEN
    INSERT INTO public.notifications (
      idempotency_key, template_key, recipient_email, patient_id, appointment_id, payload
    )
    VALUES (
      'appt:' || v_appt.id::text || ':cancelled:patient',
      'appointment_cancelled',
      pg_catalog.lower(v_pat.email),
      v_pat.id,
      v_appt.id,
      pg_catalog.jsonb_build_object('appointment_code', v_appt.appointment_code, 'slot_start', v_appt.slot_start)
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  SELECT p.email INTO v_doc_email
  FROM public.doctors AS d
  JOIN public.profiles AS p ON p.id = d.profile_id
  WHERE d.id = v_appt.doctor_id;

  IF v_doc_email IS NOT NULL THEN
    INSERT INTO public.notifications (
      idempotency_key, template_key, recipient_email, patient_id, appointment_id, payload
    )
    VALUES (
      'appt:' || v_appt.id::text || ':cancelled:doctor',
      'appointment_cancelled',
      pg_catalog.lower(v_doc_email),
      v_pat.id,
      v_appt.id,
      pg_catalog.jsonb_build_object('appointment_code', v_appt.appointment_code, 'slot_start', v_appt.slot_start, 'recipient_role', 'doctor')
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  PERFORM private.write_audit_log(
    v_uid, v_role, 'appointment.cancelled', 'appointment', v_appt.id, v_pat.id,
    'Cancelled appointment ' || v_appt.appointment_code
  );

  RETURN v_appt;
END;
$$;

CREATE OR REPLACE FUNCTION public.reschedule_appointment(
  p_appointment_id uuid,
  p_new_slot_start timestamptz,
  p_duration_minutes integer DEFAULT NULL,
  p_new_doctor_id uuid DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := private.current_user_role();
  v_hs public.hospital_settings%ROWTYPE;
  v_old public.appointments%ROWTYPE;
  v_old_doc_id uuid;
  v_target_doc_id uuid;
  v_lock_first uuid;
  v_lock_second uuid;
  v_target_doc public.doctors%ROWTYPE;
  v_pat public.patients%ROWTYPE;
  v_existing public.appointments%ROWTYPE;
  v_new public.appointments%ROWTYPE;
  v_root_id uuid;
  v_chain_count integer;
  v_duration integer;
  v_slot_end timestamptz;
  v_local_date date;
  v_local_start time;
  v_local_end time;
  v_dow smallint;
  v_fingerprint text;
  v_source text;
  v_is_patient_action boolean := false;
  v_doc_email text;
  v_old_doc_email text;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  SELECT doctor_id INTO v_old_doc_id FROM public.appointments WHERE id = p_appointment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Appointment not found.' USING ERRCODE = 'P0002';
  END IF;

  v_target_doc_id := COALESCE(p_new_doctor_id, v_old_doc_id);

  IF v_old_doc_id <= v_target_doc_id THEN
    v_lock_first := v_old_doc_id;
    v_lock_second := v_target_doc_id;
  ELSE
    v_lock_first := v_target_doc_id;
    v_lock_second := v_old_doc_id;
  END IF;

  PERFORM 1 FROM public.doctors WHERE id = v_lock_first FOR UPDATE;
  IF v_lock_second <> v_lock_first THEN
    PERFORM 1 FROM public.doctors WHERE id = v_lock_second FOR UPDATE;
  END IF;

  SELECT * INTO v_old FROM public.appointments WHERE id = p_appointment_id FOR UPDATE;
  IF v_old.doctor_id IS DISTINCT FROM v_old_doc_id THEN
    RAISE EXCEPTION 'RETRY_REQUIRED: Appointment changed concurrently; retry request.' USING ERRCODE = '40001';
  END IF;

  SELECT * INTO v_hs FROM public.hospital_settings WHERE id = 1;
  SELECT * INTO v_pat FROM public.patients WHERE id = v_old.patient_id;
  SELECT * INTO v_target_doc FROM public.doctors WHERE id = v_target_doc_id;
  IF NOT FOUND OR v_target_doc.status <> 'active' OR NOT v_target_doc.accepts_bookings THEN
    RAISE EXCEPTION 'DOCTOR_UNAVAILABLE: Target doctor is not accepting bookings.' USING ERRCODE = 'P0001';
  END IF;

  IF v_old.status <> 'confirmed' THEN
    RAISE EXCEPTION 'INVALID_STATE_TRANSITION: Only confirmed appointments can be rescheduled.' USING ERRCODE = 'P0001';
  END IF;

  v_root_id := COALESCE(v_old.original_appointment_id, v_old.id);
  v_duration := COALESCE(p_duration_minutes, v_old.duration_minutes);

  v_fingerprint := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        p_appointment_id::text || '|' || v_target_doc_id::text || '|' || p_new_slot_start::text || '|' || v_duration::text,
        'UTF8'
      )
    ),
    'hex'
  );

  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.appointments
    WHERE booked_by = v_uid AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      IF v_existing.request_fingerprint IS DISTINCT FROM v_fingerprint THEN
        RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Key reused with different parameters.' USING ERRCODE = '23505';
      END IF;
      RETURN v_existing;
    END IF;
  END IF;

  IF v_role = 'patient' THEN
    IF NOT COALESCE(private.can_access_patient(v_old.patient_id, 'book'), false) THEN
      RAISE EXCEPTION 'FORBIDDEN: Not authorized to reschedule this appointment.' USING ERRCODE = '42501';
    END IF;
    IF NOT v_old.requires_reassignment THEN
      IF v_old.slot_start < pg_catalog.now() + pg_catalog.make_interval(hours => v_hs.patient_change_cutoff_hours) THEN
        RAISE EXCEPTION 'CUTOFF_PASSED: Within 6-hour cutoff; contact Help Desk.' USING ERRCODE = 'P0001';
      END IF;
      SELECT COALESCE(pg_catalog.max(a.patient_reschedule_count), 0)::integer INTO v_chain_count
      FROM public.appointments AS a
      WHERE a.id = v_root_id OR a.original_appointment_id = v_root_id;

      IF v_chain_count >= v_hs.max_patient_reschedules THEN
        RAISE EXCEPTION 'RESCHEDULE_LIMIT_REACHED: Maximum % patient-initiated reschedules reached for this appointment chain.',
          v_hs.max_patient_reschedules
          USING ERRCODE = 'P0001';
      END IF;
      v_is_patient_action := true;
    END IF;
    v_source := 'patient_portal';
  ELSIF v_role IN ('receptionist', 'admin') THEN
    v_source := CASE WHEN v_role = 'admin' THEN 'admin' ELSE 'helpdesk' END;
  ELSE
    RAISE EXCEPTION 'FORBIDDEN: Role cannot reschedule appointments.' USING ERRCODE = '42501';
  END IF;

  IF NOT (v_duration = ANY(v_target_doc.offered_durations_minutes)) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Selected duration is not offered by target doctor.' USING ERRCODE = '22023';
  END IF;

  v_slot_end := p_new_slot_start + pg_catalog.make_interval(mins => v_duration);
  v_local_date := (p_new_slot_start AT TIME ZONE v_hs.timezone)::date;
  v_local_start := (p_new_slot_start AT TIME ZONE v_hs.timezone)::time;
  v_local_end := (v_slot_end AT TIME ZONE v_hs.timezone)::time;
  v_dow := EXTRACT(DOW FROM v_local_date)::smallint;

  IF p_new_slot_start < pg_catalog.now() + pg_catalog.make_interval(mins => v_hs.min_booking_lead_minutes)
     OR p_new_slot_start > pg_catalog.now() + pg_catalog.make_interval(days => v_hs.max_booking_horizon_days) THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Target slot violates advance booking limits.' USING ERRCODE = 'P0001';
  END IF;

  IF NOT (v_dow = ANY(v_hs.open_days_of_week))
     OR v_local_start < v_hs.operating_start_time
     OR v_local_end > v_hs.operating_end_time
     OR ((v_slot_end AT TIME ZONE v_hs.timezone)::date <> v_local_date) THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Target slot is outside hospital operating hours.' USING ERRCODE = 'P0001';
  END IF;

  IF (EXTRACT(EPOCH FROM (v_local_start - v_hs.operating_start_time))::integer % (v_hs.slot_grid_minutes * 60)) <> 0 THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Target slot is not aligned to the appointment grid.' USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.doctor_schedules AS ds
    WHERE ds.doctor_id = v_target_doc_id
      AND ds.is_active = true
      AND ds.day_of_week = v_dow
      AND ds.effective_from <= v_local_date
      AND (ds.effective_until IS NULL OR ds.effective_until >= v_local_date)
      AND ds.start_time <= v_local_start
      AND ds.end_time >= v_local_end
  ) THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Target slot is outside doctor schedule.' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.doctor_unavailability AS du
    WHERE du.cancelled_at IS NULL
      AND (du.doctor_id = v_target_doc_id OR du.doctor_id IS NULL)
      AND pg_catalog.tstzrange(du.starts_at, du.ends_at, '[)') && pg_catalog.tstzrange(p_new_slot_start, v_slot_end, '[)')
  ) THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE: Target doctor or hospital is unavailable.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.appointments
  SET
    status = 'rescheduled',
    reassignment_resolved_at = CASE WHEN requires_reassignment THEN pg_catalog.now() ELSE reassignment_resolved_at END
  WHERE id = v_old.id;

  INSERT INTO public.appointments (
    patient_id,
    doctor_id,
    department_id,
    slot_start,
    slot_end,
    duration_minutes,
    buffer_minutes_snapshot,
    blocked_range,
    status,
    booking_source,
    reason_for_visit,
    booked_by,
    original_appointment_id,
    patient_reschedule_count,
    rescheduled_from_id,
    idempotency_key,
    request_fingerprint
  )
  VALUES (
    v_old.patient_id,
    v_target_doc_id,
    v_target_doc.department_id,
    p_new_slot_start,
    v_slot_end,
    v_duration,
    v_target_doc.buffer_minutes,
    pg_catalog.tstzrange(p_new_slot_start, v_slot_end + pg_catalog.make_interval(mins => v_target_doc.buffer_minutes), '[)'),
    'confirmed',
    v_source,
    v_old.reason_for_visit,
    v_uid,
    v_root_id,
    v_old.patient_reschedule_count + CASE WHEN v_is_patient_action THEN 1 ELSE 0 END,
    v_old.id,
    p_idempotency_key,
    v_fingerprint
  )
  RETURNING * INTO v_new;

  UPDATE public.appointments SET rescheduled_to_id = v_new.id WHERE id = v_old.id;

  -- Suppress pending AND retry_scheduled reminders for the superseded appointment
  UPDATE public.notifications
  SET status = 'cancelled',
      last_error = 'appointment_rescheduled',
      lock_token = NULL,
      locked_at = NULL,
      lease_expires_at = NULL
  WHERE appointment_id = v_old.id
    AND status IN ('pending', 'retry_scheduled')
    AND template_key LIKE '%reminder%';

  INSERT INTO public.appointment_events (appointment_id, event_type, from_status, to_status, actor_id, actor_role, reason)
  VALUES
    (v_old.id, 'rescheduled', 'confirmed', 'rescheduled', v_uid, v_role, p_reason),
    (v_new.id, 'confirmed', NULL, 'confirmed', v_uid, v_role, p_reason);

  IF v_old.requires_reassignment THEN
    INSERT INTO public.appointment_events (appointment_id, event_type, actor_id, actor_role, reason)
    VALUES (v_old.id, 'reassignment_resolved', v_uid, v_role, p_reason);
  END IF;

  IF v_pat.email IS NOT NULL THEN
    INSERT INTO public.notifications (
      idempotency_key, template_key, recipient_email, patient_id, appointment_id, payload
    )
    VALUES (
      'appt:' || v_new.id::text || ':rescheduled:patient',
      'appointment_rescheduled',
      pg_catalog.lower(v_pat.email),
      v_pat.id,
      v_new.id,
      pg_catalog.jsonb_build_object('appointment_code', v_new.appointment_code, 'old_slot_start', v_old.slot_start, 'new_slot_start', v_new.slot_start)
    )
    ON CONFLICT (idempotency_key) DO NOTHING;

    IF v_new.slot_start > pg_catalog.now() + interval '24 hours' THEN
      INSERT INTO public.notifications (
        idempotency_key, template_key, recipient_email, patient_id, appointment_id, payload, scheduled_for
      )
      VALUES (
        'appt:' || v_new.id::text || ':reminder_24h',
        'appointment_reminder_24h',
        pg_catalog.lower(v_pat.email),
        v_pat.id,
        v_new.id,
        pg_catalog.jsonb_build_object('appointment_code', v_new.appointment_code, 'slot_start', v_new.slot_start),
        v_new.slot_start - interval '24 hours'
      )
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;
  END IF;

  SELECT p.email INTO v_doc_email FROM public.profiles AS p WHERE p.id = v_target_doc.profile_id;
  IF v_doc_email IS NOT NULL THEN
    INSERT INTO public.notifications (
      idempotency_key, template_key, recipient_email, patient_id, appointment_id, payload
    )
    VALUES (
      'appt:' || v_new.id::text || ':rescheduled:doctor',
      'appointment_rescheduled',
      pg_catalog.lower(v_doc_email),
      v_pat.id,
      v_new.id,
      pg_catalog.jsonb_build_object('appointment_code', v_new.appointment_code, 'old_slot_start', v_old.slot_start, 'new_slot_start', v_new.slot_start, 'recipient_role', 'doctor')
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  IF v_old_doc_id <> v_target_doc_id THEN
    SELECT p.email INTO v_old_doc_email
    FROM public.doctors AS d
    JOIN public.profiles AS p ON p.id = d.profile_id
    WHERE d.id = v_old_doc_id;

    IF v_old_doc_email IS NOT NULL THEN
      INSERT INTO public.notifications (
        idempotency_key, template_key, recipient_email, patient_id, appointment_id, payload
      )
      VALUES (
        'appt:' || v_new.id::text || ':rescheduled:old_doctor',
        'appointment_rescheduled',
        pg_catalog.lower(v_old_doc_email),
        v_pat.id,
        v_new.id,
        pg_catalog.jsonb_build_object('appointment_code', v_old.appointment_code, 'old_slot_start', v_old.slot_start, 'recipient_role', 'previous_doctor')
      )
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;
  END IF;

  PERFORM private.write_audit_log(
    v_uid, v_role, 'appointment.rescheduled', 'appointment', v_new.id, v_pat.id,
    'Rescheduled ' || v_old.appointment_code || ' to ' || v_new.appointment_code
  );

  RETURN v_new;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_doctor_leave(
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_type text DEFAULT 'leave',
  p_reason text DEFAULT NULL,
  p_doctor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := private.current_user_role();
  v_doc_id uuid := private.current_doctor_id();
  v_target uuid;
  v_type text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_type, 'leave')));
  v_reason text := NULLIF(pg_catalog.btrim(p_reason), '');
  v_leave public.doctor_unavailability%ROWTYPE;
  v_appt record;
  v_admin record;
  v_impacted integer := 0;
  v_trigger_type text;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Sign in required.' USING ERRCODE = '28000';
  END IF;

  IF p_starts_at IS NULL OR p_ends_at IS NULL OR p_ends_at <= p_starts_at THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Leave end time must be after start time.' USING ERRCODE = '22023';
  END IF;

  IF v_type NOT IN ('leave', 'holiday', 'emergency') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Invalid unavailability type.' USING ERRCODE = '22023';
  END IF;

  IF v_role = 'doctor' THEN
    IF v_type = 'holiday' THEN
      RAISE EXCEPTION 'FORBIDDEN: Only Admin may configure hospital holidays.' USING ERRCODE = '42501';
    END IF;
    IF v_doc_id IS NULL THEN
      RAISE EXCEPTION 'FORBIDDEN: No active doctor profile associated with this account.' USING ERRCODE = '42501';
    END IF;
    IF p_doctor_id IS NOT NULL AND p_doctor_id IS DISTINCT FROM v_doc_id THEN
      RAISE EXCEPTION 'FORBIDDEN: Doctors may only record their own leave.' USING ERRCODE = '42501';
    END IF;
    v_target := v_doc_id;
  ELSIF v_role = 'admin' THEN
    v_target := CASE WHEN v_type = 'holiday' THEN NULL ELSE p_doctor_id END;
  ELSE
    RAISE EXCEPTION 'FORBIDDEN: Only doctors or Admin may create leave or holidays.' USING ERRCODE = '42501';
  END IF;

  IF v_type <> 'holiday' AND v_target IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Doctor ID is required for non-holiday unavailability.' USING ERRCODE = '22023';
  END IF;

  IF v_target IS NOT NULL THEN
    PERFORM 1 FROM public.doctors WHERE id = v_target FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: Doctor not found.' USING ERRCODE = 'P0002';
    END IF;
  ELSE
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('mediflow_hospital_holidays'));
    PERFORM 1 FROM public.doctors WHERE status = 'active' ORDER BY id ASC FOR UPDATE;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.doctor_unavailability AS du
    WHERE du.cancelled_at IS NULL
      AND (
        (v_target IS NULL AND du.doctor_id IS NULL)
        OR (v_target IS NOT NULL AND du.doctor_id = v_target)
      )
      AND pg_catalog.tstzrange(du.starts_at, du.ends_at, '[)') && pg_catalog.tstzrange(p_starts_at, p_ends_at, '[)')
  ) THEN
    RAISE EXCEPTION 'LEAVE_OVERLAP: An active leave or unavailability window already overlaps this period.'
      USING ERRCODE = '23P01';
  END IF;

  INSERT INTO public.doctor_unavailability (
    doctor_id, starts_at, ends_at, type, reason, created_by
  )
  VALUES (
    v_target, p_starts_at, p_ends_at, v_type, v_reason, v_uid
  )
  RETURNING * INTO v_leave;

  v_trigger_type := CASE WHEN v_type = 'holiday' THEN 'hospital_holiday' ELSE 'doctor_leave' END;

  FOR v_appt IN
    SELECT a.id, a.patient_id, a.appointment_code, a.slot_start, p.email AS patient_email
    FROM public.appointments AS a
    JOIN public.patients AS p ON p.id = a.patient_id
    WHERE (v_target IS NULL OR a.doctor_id = v_target)
      AND a.status = 'confirmed'
      AND a.slot_start < p_ends_at
      AND a.slot_end > p_starts_at
    ORDER BY a.id ASC
    FOR UPDATE OF a
  LOOP
    UPDATE public.appointments SET requires_reassignment = true WHERE id = v_appt.id;

    INSERT INTO public.appointment_events (appointment_id, event_type, actor_id, actor_role, reason)
    VALUES (v_appt.id, 'reassignment_flagged', v_uid, v_role, COALESCE(v_reason, v_trigger_type));

    INSERT INTO public.resolution_tasks (appointment_id, trigger_type, status)
    VALUES (v_appt.id, v_trigger_type, 'open')
    ON CONFLICT (appointment_id)
      WHERE status IN ('open', 'proposal_pending_patient', 'rejected_needs_manual_assist')
      DO NOTHING;

    IF v_appt.patient_email IS NOT NULL THEN
      INSERT INTO public.notifications (
        idempotency_key, channel, template_key, recipient_email, patient_id, appointment_id, payload, scheduled_for
      )
      VALUES (
        'leave:' || v_leave.id::text || ':appt:' || v_appt.id::text,
        'email',
        'doctor_leave_patient_notice',
        pg_catalog.lower(v_appt.patient_email),
        v_appt.patient_id,
        v_appt.id,
        pg_catalog.jsonb_build_object(
          'appointment_code', v_appt.appointment_code,
          'slot_start', v_appt.slot_start,
          'trigger_type', v_trigger_type,
          'message', 'Your doctor is unavailable at your scheduled appointment time. Your appointment has been preserved and hospital staff will assist you with alternatives or cancellation.'
        ),
        pg_catalog.now()
      )
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;

    v_impacted := v_impacted + 1;
  END LOOP;

  -- Queue operational notification for active Admin staff when resolution tasks are created
  IF v_impacted > 0 THEN
    FOR v_admin IN
      SELECT p.id, p.email
      FROM public.profiles AS p
      WHERE p.role = 'admin'
        AND p.is_active = true
        AND p.email IS NOT NULL
    LOOP
      INSERT INTO public.notifications (
        idempotency_key, channel, template_key, recipient_email, recipient_profile_id, payload, scheduled_for
      )
      VALUES (
        'leave:' || v_leave.id::text || ':admin:' || v_admin.id::text,
        'email',
        'admin_leave_resolution_task',
        pg_catalog.lower(v_admin.email),
        v_admin.id,
        pg_catalog.jsonb_build_object(
          'leave_id', v_leave.id,
          'trigger_type', v_trigger_type,
          'impacted_count', v_impacted,
          'starts_at', p_starts_at,
          'ends_at', p_ends_at
        ),
        pg_catalog.now()
      )
      ON CONFLICT (idempotency_key) DO NOTHING;
    END LOOP;
  END IF;

  PERFORM private.write_audit_log(
    v_uid, v_role, 'doctor.leave_created', 'doctor_unavailability', v_leave.id, NULL,
    'Recorded ' || v_type || ' affecting ' || v_impacted::text || ' confirmed appointment(s).',
    pg_catalog.jsonb_build_object('doctor_id', v_target, 'type', v_type, 'impacted_count', v_impacted)
  );

  RETURN pg_catalog.jsonb_build_object(
    'leave', pg_catalog.to_jsonb(v_leave),
    'impacted_appointments_count', v_impacted
  );
EXCEPTION
  WHEN exclusion_violation THEN
    RAISE EXCEPTION 'LEAVE_OVERLAP: An active leave or unavailability window already overlaps this period.'
      USING ERRCODE = '23P01';
END;
$$;

-- =============================================================================
-- 10. Enable pg_cron + pg_net extensions & register idempotent Vault-backed dispatch job
--     Note: No secret or URL is hardcoded. The cron job safely does nothing until
--     Vault entries 'mediflow_dispatch_url' and 'mediflow_cron_dispatch_secret' exist.
-- =============================================================================
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION private.trigger_notification_dispatch()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_url text;
  v_secret text;
BEGIN
  SELECT decrypted_secret INTO v_url
  FROM vault.decrypted_secrets
  WHERE name = 'mediflow_dispatch_url'
  LIMIT 1;

  SELECT decrypted_secret INTO v_secret
  FROM vault.decrypted_secrets
  WHERE name = 'mediflow_cron_dispatch_secret'
  LIMIT 1;

  IF v_url IS NULL OR v_secret IS NULL OR pg_catalog.btrim(v_url) = '' OR pg_catalog.btrim(v_secret) = '' THEN
    -- Safe no-op when runtime Vault secrets are not configured (e.g., fresh local dev)
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := v_url,
    headers := pg_catalog.jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Cron-Secret', v_secret
    ),
    body := pg_catalog.jsonb_build_object('batch_size', 20, 'source', 'pg_cron'),
    timeout_milliseconds := 10000
  );
END;
$$;

REVOKE ALL ON FUNCTION private.trigger_notification_dispatch() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid)
    FROM cron.job
    WHERE jobname = 'mediflow_dispatch_notifications';

    PERFORM cron.schedule(
      'mediflow_dispatch_notifications',
      '* * * * *',
      'SELECT private.trigger_notification_dispatch();'
    );
  END IF;
END;
$$;
