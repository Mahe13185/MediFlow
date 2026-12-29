import type {
  IdentityChangeRequestValues,
  UpdatePatientProfileValues,
} from '@/features/patients/patient-schemas';
import type { IdentityChangeRequest, PatientProfile } from '@/features/patients/patient-types';
import { supabase } from '@/lib/supabase';

export interface PatientApiResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export function toSafePatientApiError(rawMessage: string): string {
  const message = rawMessage.toLowerCase();
  if (message.includes('duplicate_request') || message.includes('already exists')) {
    return 'You already have a pending change request for this field. Wait for hospital review before submitting another.';
  }
  if (message.includes('account_deactivated')) {
    return 'Your account or patient profile is currently deactivated. Contact Help Desk for assistance.';
  }
  if (message.includes('unauthenticated')) {
    return 'Your session has expired. Please sign in again.';
  }
  if (message.includes('forbidden') || message.includes('permission')) {
    return 'You do not have permission to perform this action.';
  }
  if (message.includes('validation_error:')) {
    const idx = rawMessage.indexOf(':');
    return idx >= 0
      ? rawMessage.slice(idx + 1).trim()
      : 'Please review your details and try again.';
  }
  return 'Unable to save your request right now. Please try again.';
}

function parsePatientProfile(raw: unknown): PatientProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj['id'] !== 'string' || typeof obj['patient_code'] !== 'string') {
    return null;
  }
  return raw as PatientProfile;
}

export async function fetchMyPatientProfile(): Promise<PatientApiResult<PatientProfile | null>> {
  if (!supabase) {
    return { ok: false, error: 'Database service is not configured.' };
  }

  const { data, error } = await supabase.rpc('get_my_patient_profile');
  if (error) {
    return { ok: false, error: toSafePatientApiError(error.message) };
  }

  return { ok: true, data: parsePatientProfile(data) };
}

export async function updateMyPatientProfile(
  values: UpdatePatientProfileValues,
): Promise<PatientApiResult<PatientProfile>> {
  if (!supabase) {
    return { ok: false, error: 'Database service is not configured.' };
  }

  const { data, error } = await supabase.rpc('update_my_patient_profile', {
    p_mobile_number: values.mobileNumber,
    p_gender: values.gender ?? undefined,
    p_blood_group: values.bloodGroup ?? undefined,
    p_address_line1: values.addressLine1 ?? undefined,
    p_address_line2: values.addressLine2 ?? undefined,
    p_city: values.city ?? undefined,
    p_state: values.state ?? undefined,
    p_postal_code: values.postalCode ?? undefined,
    p_emergency_contact_name: values.emergencyContactName ?? undefined,
    p_emergency_contact_phone: values.emergencyContactPhone ?? undefined,
  });

  if (error) {
    return { ok: false, error: toSafePatientApiError(error.message) };
  }

  const parsed = parsePatientProfile(data);
  if (!parsed) {
    return { ok: false, error: 'Updated profile could not be loaded. Please refresh.' };
  }

  return { ok: true, data: parsed };
}

export async function fetchMyIdentityChangeRequests(): Promise<
  PatientApiResult<IdentityChangeRequest[]>
> {
  if (!supabase) {
    return { ok: false, error: 'Database service is not configured.' };
  }

  const { data, error } = await supabase
    .from('patient_identity_change_requests')
    .select(
      'id, patient_id, requested_by, field_name, current_value, requested_value, reason, supporting_info, status, reviewed_by, reviewed_at, review_notes, created_at, updated_at',
    )
    .order('created_at', { ascending: false });

  if (error) {
    return { ok: false, error: toSafePatientApiError(error.message) };
  }

  return { ok: true, data: (data ?? []) as IdentityChangeRequest[] };
}

export async function submitIdentityChangeRequest(
  values: IdentityChangeRequestValues,
): Promise<PatientApiResult<IdentityChangeRequest>> {
  if (!supabase) {
    return { ok: false, error: 'Database service is not configured.' };
  }

  const { data, error } = await supabase.rpc('submit_patient_identity_change_request', {
    p_field_name: values.fieldName,
    p_requested_value: values.requestedValue,
    p_reason: values.reason,
    p_supporting_info: values.supportingInfo ?? undefined,
  });

  if (error) {
    return { ok: false, error: toSafePatientApiError(error.message) };
  }

  return { ok: true, data: data as IdentityChangeRequest };
}
