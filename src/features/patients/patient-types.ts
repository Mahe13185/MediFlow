export type IdentityChangeField = 'full_legal_name' | 'date_of_birth';
export type IdentityChangeStatus = 'pending' | 'approved' | 'rejected';

export interface PatientProfile {
  id: string;
  patient_code: string;
  full_legal_name: string;
  date_of_birth: string;
  email: string | null;
  mobile_number: string;
  gender: string | null;
  blood_group: string | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  is_email_notifications_enabled: boolean;
  is_active: boolean;
  account_is_active: boolean;
  email_verified: boolean;
  email_verified_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface IdentityChangeRequest {
  id: string;
  patient_id: string;
  requested_by: string;
  field_name: IdentityChangeField;
  current_value: string;
  requested_value: string;
  reason: string;
  supporting_info: string | null;
  status: IdentityChangeStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  created_at: string;
  updated_at: string;
}

export function formatPatientAddress(profile: PatientProfile): string | null {
  const parts = [
    profile.address_line1,
    profile.address_line2,
    [profile.city, profile.state].filter(Boolean).join(', '),
    profile.postal_code,
  ]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part && part.length > 0));

  return parts.length > 0 ? parts.join(', ') : null;
}

export function formatDateOfBirth(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (!year || !month || !day) return isoDate;

  const date = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function formatIdentityFieldLabel(field: IdentityChangeField): string {
  return field === 'full_legal_name' ? 'Full legal name' : 'Date of birth';
}
