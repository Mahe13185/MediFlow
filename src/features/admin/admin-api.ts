import { z } from 'zod';
import { supabase } from '@/lib/supabase';

export interface AdminResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface AdminDashboardStats {
  active_patients: number;
  active_doctors: number;
  pending_doctor_applications: number;
  pending_credential_requests: number;
  pending_identity_requests: number;
  open_resolution_tasks: number;
  todays_appointments: number;
  failed_notifications: number;
  audit_events: number;
}

export interface HelpDeskDashboardStats {
  todays_appointments: number;
  awaiting_checkin: number;
  pending_identity_requests: number;
  open_resolution_tasks: number;
  active_patients: number;
}

export interface StaffPatientRow {
  id: string;
  patient_code: string;
  full_legal_name: string;
  date_of_birth: string;
  email: string | null;
  mobile_number: string;
  is_email_notifications_enabled: boolean;
  is_active: boolean;
  created_at: string;
}

export interface StaffPatientAppointmentRow {
  id: string;
  appointment_code: string;
  doctor_id: string;
  doctor_name: string;
  department_name: string;
  slot_start: string;
  slot_end: string;
  duration_minutes: number;
  status: string;
  requires_reassignment: boolean;
  cancellation_reason: string | null;
  created_at: string;
}

export interface NotificationSummary {
  total: number;
  pending: number;
  retry_scheduled: number;
  processing: number;
  sent: number;
  delivered: number;
  delayed: number;
  bounced: number;
  complained: number;
  failed: number;
  permanently_failed: number;
  cancelled: number;
}

export interface NotificationMonitorRow {
  id: string;
  template_key: string;
  recipient_email: string;
  status: string;
  attempt_count: number;
  max_attempts: number;
  error_classification: string | null;
  last_error: string | null;
  provider_message_id: string | null;
  scheduled_for: string;
  next_attempt_at: string;
  sent_at: string | null;
  delivered_at: string | null;
  failed_at: string | null;
  appointment_id: string | null;
  created_at: string;
}

export interface AuditLogRow {
  id: string;
  actor_id: string | null;
  actor_name: string | null;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  patient_id: string | null;
  summary: string | null;
  created_at: string;
}

export interface HospitalSettingsRow {
  id: number;
  hospital_name: string;
  timezone: string;
  open_days_of_week: number[];
  operating_start_time: string;
  operating_end_time: string;
  min_booking_lead_minutes: number;
  max_booking_horizon_days: number;
  slot_grid_minutes: number;
  default_buffer_minutes: number;
  patient_change_cutoff_hours: number;
  max_patient_reschedules: number;
  max_document_size_bytes: number;
  allowed_document_mime_types: string[];
  doctor_post_consult_access_days: number | null;
  updated_by: string | null;
  updated_at: string;
}

export const walkinPatientSchema = z.object({
  fullLegalName: z.string().trim().min(2, 'Full legal name is required.').max(120),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date (YYYY-MM-DD).'),
  mobileNumber: z
    .string()
    .trim()
    .refine(
      (val) => {
        const digits = val.replace(/\D/g, '');
        return digits.length >= 7 && digits.length <= 15;
      },
      { message: 'Enter a valid mobile number (7–15 digits).' },
    ),
  email: z
    .string()
    .trim()
    .optional()
    .refine((val) => !val || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(val), {
      message: 'Enter a valid email address or leave blank.',
    }),
  gender: z.string().trim().optional(),
  bloodGroup: z.string().trim().optional(),
  addressLine1: z.string().trim().max(200).optional(),
  city: z.string().trim().max(100).optional(),
  emergencyContactName: z.string().trim().max(120).optional(),
  emergencyContactPhone: z.string().trim().max(30).optional(),
});

export const hospitalSettingsSchema = z
  .object({
    hospitalName: z.string().trim().min(2, 'Hospital name is required.').max(120),
    openDaysOfWeek: z.array(z.number().int().min(0).max(6)).min(1, 'Select at least one day.'),
    operatingStartTime: z.string().regex(/^\d{2}:\d{2}/, 'Enter opening time (HH:MM).'),
    operatingEndTime: z.string().regex(/^\d{2}:\d{2}/, 'Enter closing time (HH:MM).'),
    minBookingLeadMinutes: z.number().int().min(0).max(1440),
    maxBookingHorizonDays: z.number().int().min(1).max(90),
    slotGridMinutes: z.union([
      z.literal(5),
      z.literal(10),
      z.literal(15),
      z.literal(20),
      z.literal(30),
      z.literal(60),
    ]),
    defaultBufferMinutes: z.number().int().min(0).max(60),
    patientChangeCutoffHours: z.number().int().min(0).max(72),
    maxPatientReschedules: z.number().int().min(0).max(10),
    maxDocumentSizeMb: z.number().int().min(1).max(50),
    doctorPostConsultAccessDays: z.number().int().min(0).max(3650).nullable(),
  })
  .refine((v) => v.operatingEndTime > v.operatingStartTime, {
    message: 'Closing time must be after opening time.',
    path: ['operatingEndTime'],
  });

export function toSafeAdminError(raw: string): string {
  const m = raw.toLowerCase();
  if (m.includes('duplicate_patient')) {
    const idx = raw.indexOf(':');
    return idx >= 0 ? raw.slice(idx + 1).trim() : 'A matching patient record already exists.';
  }
  if (m.includes('validation_error:')) {
    const idx = raw.indexOf(':');
    return idx >= 0 ? raw.slice(idx + 1).trim() : 'Please verify your input values.';
  }
  if (m.includes('invalid_state:')) {
    const idx = raw.indexOf(':');
    return idx >= 0
      ? raw.slice(idx + 1).trim()
      : 'This record cannot be updated in its current state.';
  }
  if (m.includes('forbidden') || m.includes('permission')) {
    return 'You do not have permission to perform this action.';
  }
  if (m.includes('unauthenticated')) {
    return 'Please sign in again to continue.';
  }
  return 'The operation could not be completed. Please try again.';
}

export async function fetchAdminDashboardStats(): Promise<AdminResult<AdminDashboardStats>> {
  if (!supabase) return { ok: false, error: 'Database client is not configured.' };
  const { data, error } = await supabase.rpc('get_admin_dashboard_stats');
  if (error) return { ok: false, error: toSafeAdminError(error.message) };
  return { ok: true, data: data as unknown as AdminDashboardStats };
}

export async function fetchHelpDeskDashboardStats(): Promise<AdminResult<HelpDeskDashboardStats>> {
  if (!supabase) return { ok: false, error: 'Database client is not configured.' };
  const { data, error } = await supabase.rpc('get_helpdesk_dashboard_stats');
  if (error) return { ok: false, error: toSafeAdminError(error.message) };
  return { ok: true, data: data as unknown as HelpDeskDashboardStats };
}

export async function searchPatientsForStaff(
  query: string,
  limit = 25,
): Promise<AdminResult<StaffPatientRow[]>> {
  if (!supabase) return { ok: false, error: 'Database client is not configured.' };
  const { data, error } = await supabase.rpc('search_patients_for_staff', {
    p_query: query.trim() || undefined,
    p_limit: limit,
  });
  if (error) return { ok: false, error: toSafeAdminError(error.message) };
  return { ok: true, data: data ?? [] };
}

export async function fetchPatientAppointmentsForStaff(
  patientId: string,
): Promise<AdminResult<StaffPatientAppointmentRow[]>> {
  if (!supabase) return { ok: false, error: 'Database client is not configured.' };
  const { data, error } = await supabase.rpc('get_patient_appointments_for_staff', {
    p_patient_id: patientId,
  });
  if (error) return { ok: false, error: toSafeAdminError(error.message) };
  return { ok: true, data: data ?? [] };
}

export async function registerWalkinPatient(
  values: z.infer<typeof walkinPatientSchema>,
): Promise<AdminResult<StaffPatientRow>> {
  if (!supabase) return { ok: false, error: 'Database client is not configured.' };
  const parsed = walkinPatientSchema.safeParse(values);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid patient details.' };
  }
  const v = parsed.data;
  const { data, error } = await supabase.rpc('register_walkin_patient', {
    p_full_legal_name: v.fullLegalName,
    p_date_of_birth: v.dateOfBirth,
    p_mobile_number: v.mobileNumber,
    p_email: v.email || undefined,
    p_gender: v.gender || undefined,
    p_blood_group: v.bloodGroup || undefined,
    p_address_line1: v.addressLine1 || undefined,
    p_city: v.city || undefined,
    p_emergency_contact_name: v.emergencyContactName || undefined,
    p_emergency_contact_phone: v.emergencyContactPhone || undefined,
  });
  if (error) return { ok: false, error: toSafeAdminError(error.message) };
  return { ok: true, data: data as unknown as StaffPatientRow };
}

export async function fetchNotificationSummaryAdmin(): Promise<AdminResult<NotificationSummary>> {
  if (!supabase) return { ok: false, error: 'Database client is not configured.' };
  const { data, error } = await supabase.rpc('get_notification_summary_admin');
  if (error) return { ok: false, error: toSafeAdminError(error.message) };
  return { ok: true, data: data as unknown as NotificationSummary };
}

export async function listNotificationsForAdmin(
  status?: string,
  limit = 50,
): Promise<AdminResult<NotificationMonitorRow[]>> {
  if (!supabase) return { ok: false, error: 'Database client is not configured.' };
  const { data, error } = await supabase.rpc('list_notifications_for_admin', {
    p_status: status || undefined,
    p_limit: limit,
  });
  if (error) return { ok: false, error: toSafeAdminError(error.message) };
  return { ok: true, data: data ?? [] };
}

export async function retryNotificationAdmin(
  notificationId: string,
): Promise<AdminResult<{ id: string; status: string }>> {
  if (!supabase) return { ok: false, error: 'Database client is not configured.' };
  const { data, error } = await supabase.rpc('retry_notification_admin', {
    p_notification_id: notificationId,
  });
  if (error) return { ok: false, error: toSafeAdminError(error.message) };
  return { ok: true, data: data as unknown as { id: string; status: string } };
}

export async function listAuditLogsAdmin(params: {
  action?: string;
  actorRole?: string;
  entityType?: string;
  limit?: number;
  offset?: number;
}): Promise<AdminResult<AuditLogRow[]>> {
  if (!supabase) return { ok: false, error: 'Database client is not configured.' };
  const { data, error } = await supabase.rpc('list_audit_logs_admin', {
    p_action: params.action?.trim() || undefined,
    p_actor_role: params.actorRole?.trim() || undefined,
    p_entity_type: params.entityType?.trim() || undefined,
    p_limit: params.limit ?? 25,
    p_offset: params.offset ?? 0,
  });
  if (error) return { ok: false, error: toSafeAdminError(error.message) };
  return { ok: true, data: data ?? [] };
}

export async function fetchHospitalSettingsAdmin(): Promise<AdminResult<HospitalSettingsRow>> {
  if (!supabase) return { ok: false, error: 'Database client is not configured.' };
  const { data, error } = await supabase.rpc('get_hospital_settings_admin');
  if (error) return { ok: false, error: toSafeAdminError(error.message) };
  return { ok: true, data: data };
}

export async function updateHospitalSettingsAdmin(
  values: z.infer<typeof hospitalSettingsSchema>,
): Promise<AdminResult<HospitalSettingsRow>> {
  if (!supabase) return { ok: false, error: 'Database client is not configured.' };
  const parsed = hospitalSettingsSchema.safeParse(values);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid hospital settings.' };
  }
  const v = parsed.data;
  const startNorm =
    v.operatingStartTime.length === 5 ? `${v.operatingStartTime}:00` : v.operatingStartTime;
  const endNorm = v.operatingEndTime.length === 5 ? `${v.operatingEndTime}:00` : v.operatingEndTime;

  const { data, error } = await supabase.rpc('update_hospital_settings_admin', {
    p_hospital_name: v.hospitalName,
    p_open_days_of_week: v.openDaysOfWeek,
    p_operating_start_time: startNorm,
    p_operating_end_time: endNorm,
    p_min_booking_lead_minutes: v.minBookingLeadMinutes,
    p_max_booking_horizon_days: v.maxBookingHorizonDays,
    p_slot_grid_minutes: v.slotGridMinutes,
    p_default_buffer_minutes: v.defaultBufferMinutes,
    p_patient_change_cutoff_hours: v.patientChangeCutoffHours,
    p_max_patient_reschedules: v.maxPatientReschedules,
    p_max_document_size_bytes: v.maxDocumentSizeMb * 1024 * 1024,
    p_doctor_post_consult_access_days: v.doctorPostConsultAccessDays ?? undefined,
  });
  if (error) return { ok: false, error: toSafeAdminError(error.message) };
  return { ok: true, data: data };
}
