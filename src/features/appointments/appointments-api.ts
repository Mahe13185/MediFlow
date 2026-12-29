import { supabase } from '@/lib/supabase';

export interface PublicDoctor {
  id: string;
  department_id: string;
  full_name: string;
  specialty: string;
  qualifications: string;
  experience_years: number;
  bio: string | null;
  offered_durations_minutes: number[];
  profile_photo_path: string | null;
}

export interface AvailableSlot {
  slot_start: string;
  slot_end: string;
}

export interface PatientAppointmentRow {
  id: string;
  appointment_code: string;
  patient_id: string;
  doctor_id: string;
  doctor_name: string;
  doctor_specialty: string;
  department_name: string;
  slot_start: string;
  slot_end: string;
  duration_minutes: number;
  status: string;
  reason_for_visit: string | null;
  original_appointment_id: string | null;
  patient_reschedule_count: number;
  chain_reschedule_count: number;
  rescheduled_from_id: string | null;
  rescheduled_to_id: string | null;
  requires_reassignment: boolean;
  cancellation_reason: string | null;
  created_at: string;
}

export interface DoctorAppointmentRow {
  id: string;
  appointment_code: string;
  patient_code: string;
  patient_name: string;
  slot_start: string;
  slot_end: string;
  duration_minutes: number;
  status: string;
  reason_for_visit: string | null;
  requires_reassignment: boolean;
  created_at: string;
}

export interface StaffAppointmentRow {
  id: string;
  appointment_code: string;
  patient_id: string;
  patient_code: string;
  patient_name: string;
  doctor_id: string;
  doctor_name: string;
  department_name: string;
  slot_start: string;
  slot_end: string;
  duration_minutes: number;
  status: string;
  requires_reassignment: boolean;
  rescheduled_from_id: string | null;
  rescheduled_to_id: string | null;
  cancellation_reason: string | null;
  created_at: string;
}

export interface AppointmentDetailPayload {
  appointment: {
    id: string;
    appointment_code: string;
    patient_code: string;
    patient_name: string;
    doctor_name: string;
    doctor_specialty: string;
    department_name: string;
    slot_start: string;
    slot_end: string;
    duration_minutes: number;
    buffer_minutes_snapshot: number;
    status: string;
    booking_source: string;
    reason_for_visit: string | null;
    cancellation_reason: string | null;
    rescheduled_from_id: string | null;
    rescheduled_to_id: string | null;
  };
  events: Array<{
    id: string;
    event_type: string;
    from_status: string | null;
    to_status: string | null;
    actor_role: string;
    reason: string | null;
    created_at: string;
  }>;
}

export interface ResolutionProposalRow {
  task_id: string;
  appointment_id: string;
  appointment_code: string;
  original_doctor_name: string;
  original_slot_start: string;
  proposed_doctor_id: string;
  proposed_doctor_name: string;
  proposed_slot_start: string;
  proposed_duration_minutes: number;
  status: string;
  patient_response_note: string | null;
  created_at: string;
}

export interface AlternativeDoctorOption {
  doctor_id: string;
  doctor_name: string;
  specialty: string;
  department_name: string;
  offered_durations_minutes: number[];
  available_slot_count: number;
}

export interface ApptResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export function toSafeAppointmentError(rawMessage: string): string {
  const m = rawMessage.toLowerCase();
  if (m.includes('slot_unavailable') || m.includes('no_overlapping_doctor_appointments')) {
    return 'That slot is no longer available. Please choose another available time.';
  }
  if (m.includes('no_overlapping_patient_appointments')) {
    return 'You already have another confirmed appointment overlapping this time.';
  }
  if (m.includes('cutoff_passed')) {
    return 'Within 6 hours of the appointment, please contact the Help Desk for changes.';
  }
  if (m.includes('reschedule_limit_reached')) {
    return 'Maximum 2 patient-initiated reschedules reached for this appointment. Contact Help Desk for assistance.';
  }
  if (m.includes('doctor_unavailable')) {
    return 'This doctor is not currently accepting bookings.';
  }
  if (m.includes('idempotency_conflict')) {
    return 'This booking request conflicted with a previous submission. Please refresh and retry.';
  }
  if (m.includes('invalid_state') || m.includes('invalid_state_transition')) {
    return 'This action is not permitted for the current appointment status.';
  }
  if (m.includes('forbidden') || m.includes('permission')) {
    return 'You do not have permission to perform this action.';
  }
  if (m.includes('unauthenticated')) {
    return 'Please sign in again to continue.';
  }
  if (m.includes('validation_error:')) {
    const idx = rawMessage.indexOf(':');
    return idx >= 0 ? rawMessage.slice(idx + 1).trim() : 'Please review your selection.';
  }
  return 'The appointment request could not be completed. Please try again.';
}

export function formatSlotDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(d);
}

export function formatSlotTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(d);
}

export function formatAppointmentStatusLabel(status: string): string {
  switch (status) {
    case 'confirmed':
      return 'Confirmed';
    case 'checked_in':
      return 'Checked in';
    case 'in_consultation':
      return 'In consultation';
    case 'completed':
      return 'Completed';
    case 'cancelled':
      return 'Cancelled';
    case 'no_show':
      return 'No-show';
    case 'rescheduled':
      return 'Rescheduled';
    default:
      return status;
  }
}

export function appointmentBadgeVariant(
  status: string,
): 'mint' | 'accent' | 'warning' | 'destructive' | 'info' | 'muted' {
  switch (status) {
    case 'confirmed':
      return 'accent';
    case 'checked_in':
      return 'info';
    case 'in_consultation':
      return 'warning';
    case 'completed':
      return 'mint';
    case 'cancelled':
    case 'no_show':
      return 'destructive';
    default:
      return 'muted';
  }
}

export async function fetchPublicDoctors(): Promise<ApptResult<PublicDoctor[]>> {
  if (!supabase) return { ok: false, error: 'Database not configured.' };
  const { data, error } = await supabase
    .from('public_doctors_view')
    .select(
      'id, department_id, full_name, specialty, qualifications, experience_years, bio, offered_durations_minutes, profile_photo_path',
    )
    .order('full_name', { ascending: true });
  if (error) return { ok: false, error: 'Unable to load available doctors.' };
  const rows = (data ?? []).filter(
    (d): d is PublicDoctor => typeof d.id === 'string' && typeof d.full_name === 'string',
  );
  return { ok: true, data: rows };
}

export async function fetchAvailableSlots(params: {
  doctorId: string;
  fromDate: string;
  toDate: string;
  durationMinutes: number;
}): Promise<ApptResult<AvailableSlot[]>> {
  if (!supabase) return { ok: false, error: 'Database not configured.' };
  const { data, error } = await supabase.rpc('get_available_slots', {
    p_doctor_id: params.doctorId,
    p_from_date: params.fromDate,
    p_to_date: params.toDate,
    p_duration_minutes: params.durationMinutes,
  });
  if (error) return { ok: false, error: toSafeAppointmentError(error.message) };
  return { ok: true, data: data ?? [] };
}

export async function bookAppointment(params: {
  doctorId: string;
  slotStart: string;
  durationMinutes: number;
  patientId: string;
  reason?: string;
  idempotencyKey?: string;
}): Promise<ApptResult<{ id: string; appointment_code: string }>> {
  if (!supabase) return { ok: false, error: 'Database not configured.' };
  const { data, error } = await supabase.rpc('book_appointment', {
    p_doctor_id: params.doctorId,
    p_slot_start: params.slotStart,
    p_duration_minutes: params.durationMinutes,
    p_patient_id: params.patientId,
    p_reason_for_visit: params.reason?.trim() || undefined,
    p_idempotency_key: params.idempotencyKey ?? crypto.randomUUID(),
  });
  if (error || !data) return { ok: false, error: toSafeAppointmentError(error?.message ?? '') };
  return { ok: true, data: { id: data.id, appointment_code: data.appointment_code } };
}

export async function cancelAppointment(params: {
  appointmentId: string;
  reason: string;
}): Promise<ApptResult<unknown>> {
  if (!supabase) return { ok: false, error: 'Database not configured.' };
  const { data, error } = await supabase.rpc('cancel_appointment', {
    p_appointment_id: params.appointmentId,
    p_reason: params.reason.trim(),
  });
  if (error) return { ok: false, error: toSafeAppointmentError(error.message) };
  return { ok: true, data };
}

export async function rescheduleAppointment(params: {
  appointmentId: string;
  newSlotStart: string;
  durationMinutes?: number;
  newDoctorId?: string;
  reason?: string;
}): Promise<ApptResult<{ id: string; appointment_code: string }>> {
  if (!supabase) return { ok: false, error: 'Database not configured.' };
  const { data, error } = await supabase.rpc('reschedule_appointment', {
    p_appointment_id: params.appointmentId,
    p_new_slot_start: params.newSlotStart,
    p_duration_minutes: params.durationMinutes ?? undefined,
    p_new_doctor_id: params.newDoctorId ?? undefined,
    p_reason: params.reason?.trim() || undefined,
    p_idempotency_key: crypto.randomUUID(),
  });
  if (error || !data) return { ok: false, error: toSafeAppointmentError(error?.message ?? '') };
  return { ok: true, data: { id: data.id, appointment_code: data.appointment_code } };
}

export async function transitionAppointmentStatus(params: {
  appointmentId: string;
  newStatus: 'checked_in' | 'in_consultation' | 'completed' | 'no_show';
  reason?: string;
}): Promise<ApptResult<unknown>> {
  if (!supabase) return { ok: false, error: 'Database not configured.' };
  const { data, error } = await supabase.rpc('transition_appointment_status', {
    p_appointment_id: params.appointmentId,
    p_new_status: params.newStatus,
    p_reason: params.reason?.trim() || undefined,
  });
  if (error) return { ok: false, error: toSafeAppointmentError(error.message) };
  return { ok: true, data };
}

export async function listMyAppointments(): Promise<ApptResult<PatientAppointmentRow[]>> {
  if (!supabase) return { ok: false, error: 'Database not configured.' };
  const { data, error } = await supabase.rpc('list_my_appointments');
  if (error) return { ok: false, error: toSafeAppointmentError(error.message) };
  return { ok: true, data: data ?? [] };
}

export async function getAppointmentDetails(
  appointmentId: string,
): Promise<ApptResult<AppointmentDetailPayload>> {
  if (!supabase) return { ok: false, error: 'Database not configured.' };
  const { data, error } = await supabase.rpc('get_appointment_details', {
    p_appointment_id: appointmentId,
  });
  if (error || !data) return { ok: false, error: toSafeAppointmentError(error?.message ?? '') };
  return { ok: true, data: data as unknown as AppointmentDetailPayload };
}

export async function listDoctorAppointments(): Promise<ApptResult<DoctorAppointmentRow[]>> {
  if (!supabase) return { ok: false, error: 'Database not configured.' };
  const { data, error } = await supabase.rpc('list_doctor_appointments');
  if (error) return { ok: false, error: toSafeAppointmentError(error.message) };
  return { ok: true, data: data ?? [] };
}

export async function listStaffAppointments(): Promise<ApptResult<StaffAppointmentRow[]>> {
  if (!supabase) return { ok: false, error: 'Database not configured.' };
  const { data, error } = await supabase.rpc('list_staff_appointments');
  if (error) return { ok: false, error: toSafeAppointmentError(error.message) };
  return { ok: true, data: data ?? [] };
}

export async function listMyResolutionProposals(): Promise<ApptResult<ResolutionProposalRow[]>> {
  if (!supabase) return { ok: false, error: 'Database not configured.' };
  const { data, error } = await supabase.rpc('list_my_resolution_proposals');
  if (error) return { ok: false, error: toSafeAppointmentError(error.message) };
  return { ok: true, data: data ?? [] };
}

export async function respondToReplacementProposal(params: {
  taskId: string;
  accept: boolean;
  note?: string;
}): Promise<ApptResult<{ status: string; new_appointment_code?: string }>> {
  if (!supabase) return { ok: false, error: 'Database not configured.' };
  const { data, error } = await supabase.rpc('respond_to_replacement_proposal', {
    p_task_id: params.taskId,
    p_accept: params.accept,
    p_note: params.note?.trim() || undefined,
  });
  if (error || !data) return { ok: false, error: toSafeAppointmentError(error?.message ?? '') };
  return {
    ok: true,
    data: data as unknown as { status: string; new_appointment_code?: string },
  };
}

export async function getAlternativeDoctorsForTask(
  taskId: string,
): Promise<ApptResult<AlternativeDoctorOption[]>> {
  if (!supabase) return { ok: false, error: 'Database not configured.' };
  const { data, error } = await supabase.rpc('get_alternative_doctors_for_task', {
    p_task_id: taskId,
  });
  if (error) return { ok: false, error: toSafeAppointmentError(error.message) };
  return { ok: true, data: data ?? [] };
}

export async function proposeReplacementAppointment(params: {
  taskId: string;
  proposedDoctorId: string;
  proposedSlotStart: string;
  durationMinutes?: number;
}): Promise<ApptResult<unknown>> {
  if (!supabase) return { ok: false, error: 'Database not configured.' };
  const { data, error } = await supabase.rpc('propose_replacement_appointment', {
    p_task_id: params.taskId,
    p_proposed_doctor_id: params.proposedDoctorId,
    p_proposed_slot_start: params.proposedSlotStart,
    p_proposed_duration_minutes: params.durationMinutes ?? undefined,
  });
  if (error) return { ok: false, error: toSafeAppointmentError(error.message) };
  return { ok: true, data };
}
