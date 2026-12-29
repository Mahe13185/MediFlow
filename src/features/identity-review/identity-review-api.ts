import { z } from 'zod';
import type { IdentityChangeField, IdentityChangeStatus } from '@/features/patients/patient-types';
import { supabase } from '@/lib/supabase';

export type ReviewStatusFilter = 'pending' | 'approved' | 'rejected' | 'all';
export type ReviewDecision = 'approved' | 'rejected';

export interface StaffIdentityChangeRequest {
  id: string;
  patient_id: string;
  patient_code: string;
  patient_full_legal_name: string;
  requested_by: string;
  field_name: IdentityChangeField;
  current_value: string;
  requested_value: string;
  reason: string;
  supporting_info: string | null;
  status: IdentityChangeStatus;
  reviewed_by: string | null;
  reviewer_name: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReviewApiResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export const rejectionCommentSchema = z
  .string()
  .trim()
  .min(5, 'Provide a meaningful rejection comment (at least 5 characters).')
  .max(1000, 'Review comment must be 1,000 characters or fewer.');

export const approvalCommentSchema = z
  .string()
  .trim()
  .max(1000, 'Review comment must be 1,000 characters or fewer.');

export function toSafeReviewError(rawMessage: string): string {
  const normalized = rawMessage.toLowerCase();
  if (normalized.includes('already_reviewed')) {
    return 'This request has already been reviewed by another staff member. Refresh the queue to see the latest decision.';
  }
  if (normalized.includes('cannot approve or reject their own')) {
    return 'You cannot review your own identity change request.';
  }
  if (normalized.includes('account_deactivated')) {
    return 'Your staff account is inactive. Contact hospital administration.';
  }
  if (normalized.includes('unauthenticated')) {
    return 'Your session has expired. Please sign in again.';
  }
  if (normalized.includes('forbidden') || normalized.includes('permission')) {
    return 'You do not have permission to review identity change requests.';
  }
  if (normalized.includes('not_found')) {
    return 'This identity change request could not be found.';
  }
  if (normalized.includes('validation_error:')) {
    const idx = rawMessage.indexOf(':');
    return idx >= 0 ? rawMessage.slice(idx + 1).trim() : 'Please check your review input.';
  }
  return 'Unable to complete the review request right now. Please try again.';
}

export function formatShortRequestId(id: string): string {
  return id.slice(0, 8).toUpperCase();
}

export function formatReviewTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export async function fetchIdentityChangeReviewQueue(
  statusFilter: ReviewStatusFilter,
): Promise<ReviewApiResult<StaffIdentityChangeRequest[]>> {
  if (!supabase) {
    return { ok: false, error: 'Database service is not configured.' };
  }

  const { data, error } = await supabase.rpc('list_patient_identity_change_requests', {
    p_status: statusFilter === 'all' ? undefined : statusFilter,
  });

  if (error) {
    return { ok: false, error: toSafeReviewError(error.message) };
  }

  return { ok: true, data: (data ?? []) as StaffIdentityChangeRequest[] };
}

export async function submitIdentityChangeDecision(params: {
  requestId: string;
  decision: ReviewDecision;
  reviewNotes: string;
}): Promise<ReviewApiResult<unknown>> {
  if (!supabase) {
    return { ok: false, error: 'Database service is not configured.' };
  }

  const trimmed = params.reviewNotes.trim();
  const { data, error } = await supabase.rpc('review_patient_identity_change_request', {
    p_request_id: params.requestId,
    p_decision: params.decision,
    p_review_notes: trimmed.length > 0 ? trimmed : undefined,
  });

  if (error) {
    return { ok: false, error: toSafeReviewError(error.message) };
  }

  return { ok: true, data };
}
