-- MediFlow Phase 3 — Database Constraint & Security Verification Script
-- Run against a local/disposable database AFTER applying migrations + seed.sql:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/schema_smoke_test.sql
-- Everything runs inside a transaction and ROLLS BACK at the end.

BEGIN;

DO $$
DECLARE
  v_code_1 text;
  v_code_2 text;
  v_code_2027 text;
  v_has_license boolean;
  v_err_caught boolean;
BEGIN
  -- 1. Yearly atomic patient_code generation & reset (MF-YYYY-000001)
  v_code_1 := private.next_patient_code(2026);
  v_code_2 := private.next_patient_code(2026);
  v_code_2027 := private.next_patient_code(2027);

  IF v_code_1 = v_code_2 THEN
    RAISE EXCEPTION 'FAIL: Duplicate patient codes generated in same year!';
  END IF;
  IF v_code_2027 <> 'MF-2027-000001' THEN
    RAISE EXCEPTION 'FAIL: Expected annual reset MF-2027-000001, got %', v_code_2027;
  END IF;

  -- 2. public_doctors_view must NOT expose license_number
  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'public_doctors_view'
      AND column_name = 'license_number'
  ) INTO v_has_license;

  IF v_has_license THEN
    RAISE EXCEPTION 'FAIL: public_doctors_view leaks license_number!';
  END IF;

  -- 3. audit_logs immutability trigger rejects UPDATE/DELETE
  INSERT INTO public.audit_logs (actor_role, action, entity_type, summary)
  VALUES ('system', 'test.smoke', 'smoke', 'Smoke test audit entry');

  v_err_caught := false;
  BEGIN
    UPDATE public.audit_logs SET summary = 'tampered' WHERE action = 'test.smoke';
  EXCEPTION WHEN insufficient_privilege THEN
    v_err_caught := true;
  END;

  IF NOT v_err_caught THEN
    RAISE EXCEPTION 'FAIL: audit_logs UPDATE was not blocked!';
  END IF;

  RAISE NOTICE 'PASS: All smoke checks succeeded (patient IDs, hidden license_number, immutable audit_logs).';
END;
$$;

ROLLBACK;
