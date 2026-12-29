-- MediFlow Phase 3 — Migration 000001
-- Extensions, non-exposed private schema, utility triggers, and atomic yearly patient ID counter.
-- Status: Reflects user-preferred proposals pending hospital/client sign-off.

-- 1. Required PostgreSQL extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 2. Non-exposed private schema (excluded from PostgREST schemas in supabase/config.toml)
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
REVOKE ALL ON SCHEMA private FROM anon;
REVOKE ALL ON SCHEMA private FROM authenticated;

-- 3. Generic updated_at maintenance trigger
CREATE OR REPLACE FUNCTION private.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.set_updated_at() FROM PUBLIC, anon, authenticated;

-- 4. Append-only immutability guard for audit_logs and appointment_events (ADR-12)
CREATE OR REPLACE FUNCTION private.prevent_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Table %.% is append-only; % operations are prohibited.',
    TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION private.prevent_mutation() FROM PUBLIC, anon, authenticated;

-- 5. Atomic yearly counter for patient_code format MF-YYYY-000001 (annual reset)
-- Prevents duplicate patient IDs under concurrent registrations.
CREATE TABLE IF NOT EXISTS private.patient_id_counters (
  counter_year integer PRIMARY KEY CHECK (counter_year BETWEEN 2020 AND 2100),
  last_value bigint NOT NULL DEFAULT 0 CHECK (last_value >= 0)
);

REVOKE ALL ON TABLE private.patient_id_counters FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.next_patient_code(p_year integer DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_year integer;
  v_seq bigint;
BEGIN
  v_year := COALESCE(
    p_year,
    EXTRACT(YEAR FROM (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata'))::integer
  );

  INSERT INTO private.patient_id_counters (counter_year, last_value)
  VALUES (v_year, 1)
  ON CONFLICT (counter_year)
  DO UPDATE SET last_value = private.patient_id_counters.last_value + 1
  RETURNING last_value INTO v_seq;

  RETURN 'MF-' || v_year::text || '-' || pg_catalog.lpad(v_seq::text, 6, '0');
END;
$$;

REVOKE ALL ON FUNCTION private.next_patient_code(integer) FROM PUBLIC, anon, authenticated;

-- 6. Reusable human-readable counters for doctor/appointment codes (example formats provisional)
CREATE SEQUENCE IF NOT EXISTS private.doctor_code_seq START 1;
CREATE SEQUENCE IF NOT EXISTS private.appointment_code_seq START 1;
REVOKE ALL ON SEQUENCE private.doctor_code_seq FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE private.appointment_code_seq FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.next_doctor_code()
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT 'DR-' || pg_catalog.lpad(pg_catalog.nextval('private.doctor_code_seq')::text, 4, '0');
$$;

CREATE OR REPLACE FUNCTION private.next_appointment_code()
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT 'APT-'
    || EXTRACT(YEAR FROM (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata'))::text
    || '-'
    || pg_catalog.lpad(pg_catalog.nextval('private.appointment_code_seq')::text, 6, '0');
$$;

REVOKE ALL ON FUNCTION private.next_doctor_code() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.next_appointment_code() FROM PUBLIC, anon, authenticated;
