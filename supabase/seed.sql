-- MediFlow Synthetic Seed Data (LOCAL / DEV / STAGING ONLY — NEVER run in Production)
-- Contains zero real patient or doctor information.

INSERT INTO public.hospital_settings (
  id,
  hospital_name,
  timezone,
  open_days_of_week,
  operating_start_time,
  operating_end_time,
  min_booking_lead_minutes,
  max_booking_horizon_days,
  slot_grid_minutes,
  default_buffer_minutes,
  patient_change_cutoff_hours,
  max_patient_reschedules,
  max_document_size_bytes,
  allowed_document_mime_types,
  doctor_post_consult_access_days
)
VALUES (
  1,
  'MediFlow Hospital (Synthetic Dev)',
  'Asia/Kolkata',
  ARRAY[1, 2, 3, 4, 5, 6]::smallint[],
  '09:00',
  '18:00',
  60,
  30,
  15,
  10,
  6,
  2,
  10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png']::text[],
  NULL -- Left NULL until hospital defines exact post-consultation window
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.departments (name, slug, description, display_order)
VALUES
  ('General Medicine', 'general-medicine', 'Primary adult consultations and preventive care.', 1),
  ('Cardiology', 'cardiology', 'Heart health diagnostics and specialist consultations.', 2),
  ('Pediatrics', 'pediatrics', 'Infants, children, and adolescent care.', 3),
  ('Orthopedics', 'orthopedics', 'Bone, joint, and musculoskeletal care.', 4),
  ('Dermatology', 'dermatology', 'Skin, hair, and nail specialist care.', 5)
ON CONFLICT (slug) DO NOTHING;
