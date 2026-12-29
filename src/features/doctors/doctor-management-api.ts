import { z } from 'zod';
import { supabase } from '@/lib/supabase';

export interface DoctorProfileData {
  id: string;
  profile_id: string;
  doctor_code: string;
  full_name: string;
  email: string;
  phone: string | null;
  department_id: string;
  department_name: string;
  specialty: string;
  qualifications: string;
  license_number: string;
  experience_years: number;
  bio: string | null;
  profile_photo_path: string | null;
  offered_durations_minutes: number[];
  buffer_minutes: number;
  status: 'active' | 'deactivated';
  accepts_bookings: boolean;
  hospital_timezone: string;
  open_days_of_week: number[];
  operating_start_time: string;
  operating_end_time: string;
  slot_grid_minutes: number;
  default_buffer_minutes: number;
}

export interface DoctorCredentialChangeRequest {
  id: string;
  doctor_id: string;
  doctor_code: string;
  doctor_name: string;
  current_license_number: string;
  current_qualifications: string;
  current_specialty: string;
  proposed_license_number: string | null;
  proposed_qualifications: string | null;
  proposed_specialty: string | null;
  reason: string | null;
  status: 'pending' | 'approved' | 'rejected';
  requested_by: string;
  reviewed_by: string | null;
  reviewer_name: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  created_at: string;
}

export interface DoctorScheduleRow {
  id: string;
  doctor_id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  effective_from: string;
  effective_until: string | null;
  is_active: boolean;
  created_at: string;
}

export interface DoctorLeaveRow {
  id: string;
  doctor_id: string | null;
  doctor_name: string | null;
  starts_at: string;
  ends_at: string;
  type: 'leave' | 'holiday' | 'blocked' | 'emergency' | 'break';
  reason: string | null;
  cancelled_at: string | null;
  created_at: string;
}

export interface ResolutionTaskRow {
  id: string;
  appointment_id: string;
  appointment_code: string;
  slot_start: string;
  slot_end: string;
  duration_minutes: number;
  patient_code: string;
  doctor_id: string;
  doctor_name: string;
  department_id: string;
  trigger_type: string;
  status: string;
  created_at: string;
}

export interface AdminDoctorSummary {
  id: string;
  doctor_code: string;
  full_name: string;
  department_name: string;
  specialty: string;
  qualifications: string;
  status: string;
  accepts_bookings: boolean;
  offered_durations_minutes: number[];
}

export interface MgmtResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

const phoneRegex = /^[+\d][\d\s()-]{6,19}$/;

export const DAY_LABELS: Readonly<Record<number, string>> = {
  0: 'Sunday',
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
};

export const doctorProfileUpdateSchema = z.object({
  phone: z
    .string()
    .trim()
    .min(7, 'Enter a valid contact phone number.')
    .max(20, 'Phone number is too long.')
    .regex(phoneRegex, 'Enter a valid contact phone number.'),
  bio: z
    .string()
    .trim()
    .max(2000, 'Bio must be 2,000 characters or fewer.')
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  experienceYears: z
    .number({ message: 'Enter years of experience.' })
    .int('Enter a whole number.')
    .min(0, 'Cannot be negative.')
    .max(70, 'Must be 0–70.'),
  offeredDurations: z
    .array(z.union([z.literal(15), z.literal(30), z.literal(60)]))
    .min(1, 'Select at least one appointment duration.'),
});

export const doctorCredentialRequestSchema = z.object({
  proposedLicenseNumber: z
    .string()
    .trim()
    .max(80, 'Must be 80 characters or fewer.')
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  proposedQualifications: z
    .string()
    .trim()
    .max(300, 'Must be 300 characters or fewer.')
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  proposedSpecialty: z
    .string()
    .trim()
    .max(120, 'Must be 120 characters or fewer.')
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  reason: z
    .string()
    .trim()
    .min(5, 'Provide a brief reason (at least 5 characters).')
    .max(1000, 'Reason must be 1,000 characters or fewer.'),
});

export function toSafeDoctorMgmtError(rawMessage: string): string {
  const m = rawMessage.toLowerCase();
  if (m.includes('schedule_conflict')) {
    const idx = rawMessage.indexOf(':');
    return idx >= 0
      ? rawMessage.slice(idx + 1).trim()
      : 'This change conflicts with existing confirmed appointments.';
  }
  if (m.includes('schedule_overlap')) {
    return 'This schedule window overlaps an existing active window on the same day.';
  }
  if (m.includes('leave_overlap')) {
    return 'An active leave or unavailability window already overlaps this period.';
  }
  if (m.includes('duplicate_request')) {
    return 'You already have a pending credential change request awaiting Admin review.';
  }
  if (m.includes('already_reviewed')) {
    return 'This request has already been reviewed. Refresh to view the latest decision.';
  }
  if (m.includes('conflict:')) {
    return 'The proposed registration number is already associated with another doctor.';
  }
  if (m.includes('forbidden') || m.includes('permission')) {
    return 'You do not have permission to perform this action.';
  }
  if (m.includes('unauthenticated')) {
    return 'Your session has expired. Please sign in again.';
  }
  if (m.includes('validation_error:')) {
    const idx = rawMessage.indexOf(':');
    return idx >= 0 ? rawMessage.slice(idx + 1).trim() : 'Please review your inputs.';
  }
  return 'The operation could not be completed right now. Please try again.';
}

export function formatTimeShort(pgTime: string): string {
  return pgTime.slice(0, 5);
}

export async function fetchMyDoctorProfile(): Promise<MgmtResult<DoctorProfileData>> {
  if (!supabase) return { ok: false, error: 'Database service is not configured.' };
  const { data, error } = await supabase.rpc('get_my_doctor_profile');
  if (error || !data) return { ok: false, error: toSafeDoctorMgmtError(error?.message ?? '') };
  return { ok: true, data: data as unknown as DoctorProfileData };
}

export async function updateMyDoctorProfile(params: {
  phone: string;
  bio?: string;
  experienceYears: number;
  offeredDurations: number[];
}): Promise<MgmtResult<DoctorProfileData>> {
  if (!supabase) return { ok: false, error: 'Database service is not configured.' };
  const { data, error } = await supabase.rpc('update_my_doctor_profile', {
    p_phone: params.phone,
    p_bio: params.bio ?? undefined,
    p_experience_years: params.experienceYears,
    p_offered_durations_minutes: params.offeredDurations,
  });
  if (error || !data) return { ok: false, error: toSafeDoctorMgmtError(error?.message ?? '') };
  return { ok: true, data: data as unknown as DoctorProfileData };
}

export async function submitDoctorCredentialChange(params: {
  proposedLicenseNumber?: string;
  proposedQualifications?: string;
  proposedSpecialty?: string;
  reason: string;
}): Promise<MgmtResult<unknown>> {
  if (!supabase) return { ok: false, error: 'Database service is not configured.' };
  const { data, error } = await supabase.rpc('submit_doctor_profile_change_request', {
    p_proposed_license_number: params.proposedLicenseNumber ?? undefined,
    p_proposed_qualifications: params.proposedQualifications ?? undefined,
    p_proposed_specialty: params.proposedSpecialty ?? undefined,
    p_reason: params.reason,
  });
  if (error) return { ok: false, error: toSafeDoctorMgmtError(error.message) };
  return { ok: true, data };
}

export async function listDoctorCredentialChanges(
  status?: 'pending' | 'approved' | 'rejected',
): Promise<MgmtResult<DoctorCredentialChangeRequest[]>> {
  if (!supabase) return { ok: false, error: 'Database service is not configured.' };
  const { data, error } = await supabase.rpc('list_doctor_profile_change_requests', {
    p_status: status ?? undefined,
  });
  if (error) return { ok: false, error: toSafeDoctorMgmtError(error.message) };
  return { ok: true, data: (data ?? []) as DoctorCredentialChangeRequest[] };
}

export async function reviewDoctorCredentialChange(params: {
  requestId: string;
  decision: 'approved' | 'rejected';
  reviewNotes: string;
}): Promise<MgmtResult<unknown>> {
  if (!supabase) return { ok: false, error: 'Database service is not configured.' };
  const trimmed = params.reviewNotes.trim();
  const { data, error } = await supabase.rpc('review_doctor_profile_change_request', {
    p_request_id: params.requestId,
    p_decision: params.decision,
    p_review_notes: trimmed.length > 0 ? trimmed : undefined,
  });
  if (error) return { ok: false, error: toSafeDoctorMgmtError(error.message) };
  return { ok: true, data };
}

export async function listDoctorSchedules(
  doctorId?: string,
): Promise<MgmtResult<DoctorScheduleRow[]>> {
  if (!supabase) return { ok: false, error: 'Database service is not configured.' };
  const { data, error } = await supabase.rpc('list_doctor_schedules', {
    p_doctor_id: doctorId ?? undefined,
  });
  if (error) return { ok: false, error: toSafeDoctorMgmtError(error.message) };
  return { ok: true, data: data ?? [] };
}

export async function createDoctorSchedule(params: {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  doctorId?: string;
}): Promise<MgmtResult<unknown>> {
  if (!supabase) return { ok: false, error: 'Database service is not configured.' };
  const { data, error } = await supabase.rpc('create_doctor_schedule', {
    p_day_of_week: params.dayOfWeek,
    p_start_time: params.startTime,
    p_end_time: params.endTime,
    p_doctor_id: params.doctorId ?? undefined,
  });
  if (error) return { ok: false, error: toSafeDoctorMgmtError(error.message) };
  return { ok: true, data };
}

export async function updateDoctorSchedule(params: {
  scheduleId: string;
  startTime: string;
  endTime: string;
  isActive: boolean;
}): Promise<MgmtResult<unknown>> {
  if (!supabase) return { ok: false, error: 'Database service is not configured.' };
  const { data, error } = await supabase.rpc('update_doctor_schedule', {
    p_schedule_id: params.scheduleId,
    p_new_start_time: params.startTime,
    p_new_end_time: params.endTime,
    p_is_active: params.isActive,
  });
  if (error) return { ok: false, error: toSafeDoctorMgmtError(error.message) };
  return { ok: true, data };
}

export async function createDoctorLeave(params: {
  startsAt: string;
  endsAt: string;
  type: 'leave' | 'holiday' | 'blocked' | 'emergency' | 'break';
  reason?: string;
  doctorId?: string;
}): Promise<MgmtResult<{ impacted_appointments_count: number }>> {
  if (!supabase) return { ok: false, error: 'Database service is not configured.' };
  const { data, error } = await supabase.rpc('create_doctor_leave', {
    p_starts_at: params.startsAt,
    p_ends_at: params.endsAt,
    p_type: params.type,
    p_reason: params.reason?.trim() || undefined,
    p_doctor_id: params.doctorId ?? undefined,
  });
  if (error) return { ok: false, error: toSafeDoctorMgmtError(error.message) };
  return {
    ok: true,
    data: data as unknown as { impacted_appointments_count: number },
  };
}

export async function cancelDoctorLeave(leaveId: string): Promise<MgmtResult<unknown>> {
  if (!supabase) return { ok: false, error: 'Database service is not configured.' };
  const { data, error } = await supabase.rpc('cancel_doctor_leave', { p_leave_id: leaveId });
  if (error) return { ok: false, error: toSafeDoctorMgmtError(error.message) };
  return { ok: true, data };
}

export async function listDoctorLeaves(doctorId?: string): Promise<MgmtResult<DoctorLeaveRow[]>> {
  if (!supabase) return { ok: false, error: 'Database service is not configured.' };
  const { data, error } = await supabase.rpc('list_doctor_leaves', {
    p_doctor_id: doctorId ?? undefined,
  });
  if (error) return { ok: false, error: toSafeDoctorMgmtError(error.message) };
  return { ok: true, data: (data ?? []) as DoctorLeaveRow[] };
}

export async function listResolutionTasks(
  status?: string,
): Promise<MgmtResult<ResolutionTaskRow[]>> {
  if (!supabase) return { ok: false, error: 'Database service is not configured.' };
  const { data, error } = await supabase.rpc('list_resolution_tasks', {
    p_status: status ?? undefined,
  });
  if (error) return { ok: false, error: toSafeDoctorMgmtError(error.message) };
  return { ok: true, data: data ?? [] };
}

export async function listDoctorsForAdmin(): Promise<MgmtResult<AdminDoctorSummary[]>> {
  if (!supabase) return { ok: false, error: 'Database service is not configured.' };
  const { data, error } = await supabase.rpc('list_active_doctors_for_admin');
  if (error) return { ok: false, error: toSafeDoctorMgmtError(error.message) };
  return { ok: true, data: data ?? [] };
}
