import { z } from 'zod';
import { supabase } from '@/lib/supabase';

export type DoctorApplicationStatus = 'pending' | 'under_review' | 'approved' | 'rejected';
export type DoctorProvisioningStatus = 'not_started' | 'in_progress' | 'provisioned' | 'failed';
export type DoctorApplicationFilter = 'pending' | 'approved' | 'rejected' | 'all';
export type DoctorApplicationDecision = 'approved' | 'rejected';

export interface PublicDepartment {
  id: string;
  name: string;
  slug: string;
  description: string | null;
}

export interface DoctorApplicationRecord {
  id: string;
  applicant_email: string;
  full_name: string;
  phone: string;
  department_id: string | null;
  department_name: string | null;
  specialty: string;
  qualifications: string;
  license_number: string;
  experience_years: number;
  bio: string | null;
  profile_photo_path: string | null;
  credential_proof_paths: string[] | null;
  status: DoctorApplicationStatus;
  reviewed_by: string | null;
  reviewer_name: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  rejection_reason: string | null;
  created_doctor_id: string | null;
  provisioning_status: DoctorProvisioningStatus;
  provisioning_error: string | null;
  provisioning_attempts: number;
  provisioned_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface OnboardingApiResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

const phoneRegex = /^[+\d][\d\s()-]{6,19}$/;

export const doctorApplicationSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters.')
    .max(150, 'Full name must be 150 characters or fewer.'),
  email: z
    .string()
    .trim()
    .min(1, 'Email address is required.')
    .pipe(z.email('Enter a valid email address.')),
  phone: z
    .string()
    .trim()
    .min(7, 'Enter a valid mobile number.')
    .max(20, 'Mobile number is too long.')
    .regex(phoneRegex, 'Enter a valid mobile number.'),
  departmentId: z.string().trim().min(1, 'Select a department.'),
  specialty: z
    .string()
    .trim()
    .min(2, 'Specialization must be at least 2 characters.')
    .max(120, 'Specialization must be 120 characters or fewer.'),
  qualifications: z
    .string()
    .trim()
    .min(2, 'Qualifications are required.')
    .max(300, 'Qualifications must be 300 characters or fewer.'),
  licenseNumber: z
    .string()
    .trim()
    .min(3, 'Medical registration number must be at least 3 characters.')
    .max(80, 'Medical registration number must be 80 characters or fewer.'),
  experienceYears: z
    .number({ message: 'Enter years of experience.' })
    .int('Enter a whole number of years.')
    .min(0, 'Years of experience cannot be negative.')
    .max(70, 'Enter a valid number of years (0–70).'),
  bio: z
    .string()
    .trim()
    .max(2000, 'Professional summary must be 2,000 characters or fewer.')
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
});

export type DoctorApplicationValues = z.infer<typeof doctorApplicationSchema>;

export const doctorReviewRejectionSchema = z
  .string()
  .trim()
  .min(5, 'Provide a meaningful rejection reason (at least 5 characters).')
  .max(1000, 'Review notes must be 1,000 characters or fewer.');

export const doctorReviewApprovalSchema = z
  .string()
  .trim()
  .max(1000, 'Review notes must be 1,000 characters or fewer.');

export function normalizeRegistrationNumber(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toUpperCase();
}

export function toSafeOnboardingError(rawMessage: string): string {
  const normalized = rawMessage.toLowerCase();
  if (normalized.includes('duplicate_application')) {
    return 'An application with these details cannot be submitted right now. If you already applied, please contact hospital administration.';
  }
  if (normalized.includes('rate_limited')) {
    return 'Too many applications were submitted recently. Please wait and try again later.';
  }
  if (normalized.includes('already_reviewed')) {
    return 'This application has already been reviewed. Refresh the queue to view the latest decision.';
  }
  if (normalized.includes('cannot review their own')) {
    return 'Applicants cannot approve or reject their own application.';
  }
  if (normalized.includes('conflict:')) {
    return 'A doctor record with this medical registration number already exists.';
  }
  if (normalized.includes('in_progress')) {
    return 'Account provisioning is already in progress for this application.';
  }
  if (normalized.includes('forbidden') || normalized.includes('permission')) {
    return 'Only active Admin staff can perform this action.';
  }
  if (normalized.includes('unauthenticated')) {
    return 'Your session has expired. Please sign in again.';
  }
  if (normalized.includes('validation_error:')) {
    const idx = rawMessage.indexOf(':');
    return idx >= 0
      ? rawMessage.slice(idx + 1).trim()
      : 'Please review your entries and try again.';
  }
  return 'The request could not be completed right now. Please try again.';
}

export async function fetchActiveDepartments(): Promise<OnboardingApiResult<PublicDepartment[]>> {
  if (!supabase) {
    return { ok: false, error: 'Database service is not configured.' };
  }

  const { data, error } = await supabase
    .from('public_departments_view')
    .select('id, name, slug, description')
    .order('display_order', { ascending: true });

  if (error) {
    return { ok: false, error: 'Unable to load hospital departments right now.' };
  }

  return {
    ok: true,
    data: (data ?? []).filter(
      (d): d is PublicDepartment => typeof d.id === 'string' && typeof d.name === 'string',
    ),
  };
}

export async function submitDoctorApplication(
  values: DoctorApplicationValues,
): Promise<OnboardingApiResult<{ id: string; status: string; submitted_at: string }>> {
  if (!supabase) {
    return { ok: false, error: 'Application service is not configured.' };
  }

  const { data, error } = await supabase.rpc('submit_doctor_application', {
    p_full_name: values.fullName,
    p_applicant_email: values.email.trim().toLowerCase(),
    p_phone: values.phone,
    p_department_id: values.departmentId,
    p_specialty: values.specialty,
    p_qualifications: values.qualifications,
    p_license_number: normalizeRegistrationNumber(values.licenseNumber),
    p_experience_years: values.experienceYears,
    p_bio: values.bio ?? undefined,
  });

  if (error) {
    return { ok: false, error: toSafeOnboardingError(error.message) };
  }

  return {
    ok: true,
    data: data as { id: string; status: string; submitted_at: string },
  };
}

export async function listDoctorApplications(
  statusFilter: DoctorApplicationFilter,
): Promise<OnboardingApiResult<DoctorApplicationRecord[]>> {
  if (!supabase) {
    return { ok: false, error: 'Database service is not configured.' };
  }

  const { data, error } = await supabase.rpc('list_doctor_applications', {
    p_status: statusFilter === 'all' ? undefined : statusFilter,
  });

  if (error) {
    return { ok: false, error: toSafeOnboardingError(error.message) };
  }

  return { ok: true, data: (data ?? []) as DoctorApplicationRecord[] };
}

export async function reviewDoctorApplication(params: {
  applicationId: string;
  decision: DoctorApplicationDecision;
  reviewNotes: string;
}): Promise<OnboardingApiResult<unknown>> {
  if (!supabase) {
    return { ok: false, error: 'Database service is not configured.' };
  }

  const trimmed = params.reviewNotes.trim();
  const { data, error } = await supabase.rpc('review_doctor_application', {
    p_application_id: params.applicationId,
    p_decision: params.decision,
    p_review_notes: trimmed.length > 0 ? trimmed : undefined,
  });

  if (error) {
    return { ok: false, error: toSafeOnboardingError(error.message) };
  }

  return { ok: true, data };
}

export async function provisionApprovedDoctor(applicationId: string): Promise<
  OnboardingApiResult<{
    doctor_id?: string;
    doctor_code?: string;
    provisioning_status: string;
    idempotent_replay?: boolean;
  }>
> {
  if (!supabase) {
    return { ok: false, error: 'Provisioning service is not configured.' };
  }

  const response = await supabase.functions.invoke<{
    doctor_id?: string;
    doctor_code?: string;
    provisioning_status?: string;
    idempotent_replay?: boolean;
    error?: string;
  }>('provision-doctor', {
    body: { application_id: applicationId },
  });

  if (response.error) {
    return {
      ok: false,
      error:
        'Trusted account provisioning service is unavailable or failed. The application remains approved and can be safely retried.',
    };
  }

  const payload = response.data;

  if (!payload || payload.error || payload.provisioning_status === 'failed') {
    return {
      ok: false,
      error:
        payload?.error ??
        'Doctor account provisioning did not complete. The application remains approved and can be safely retried.',
    };
  }

  return {
    ok: true,
    data: {
      doctor_id: payload.doctor_id,
      doctor_code: payload.doctor_code,
      provisioning_status: payload.provisioning_status ?? 'provisioned',
      idempotent_replay: payload.idempotent_replay,
    },
  };
}
