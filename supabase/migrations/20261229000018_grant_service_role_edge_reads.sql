-- MediFlow Forward-Only Fix (Migration 000018)
-- Grants least-privilege SELECT to service_role ONLY on the two tables queried
-- directly by Supabase Edge Functions:
--   - public.profiles (provision-doctor, dispatch-notifications, document-upload, get-document-download-url)
--   - public.hospital_settings (document-upload)
--
-- Required on Supabase Cloud PG 17 where table privileges on public.profiles and
-- public.hospital_settings were revoked from service_role. RLS remains ENABLED + FORCED;
-- service_role continues to operate strictly inside trusted server-side Edge Functions.

GRANT SELECT ON TABLE public.profiles TO service_role;
GRANT SELECT ON TABLE public.hospital_settings TO service_role;
