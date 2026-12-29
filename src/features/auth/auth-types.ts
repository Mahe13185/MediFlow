import type { UserRole } from '@/types';

/**
 * Authoritative account context returned by public.get_my_account_context().
 * Always fetched from PostgreSQL — never derived from browser-editable user_metadata.
 */
export interface AccountContext {
  id: string;
  role: UserRole;
  email: string;
  full_name: string;
  phone: string | null;
  is_active: boolean;
  email_verified: boolean;
  email_verified_at: string | null;
  patient_id: string | null;
  patient_code: string | null;
  patient_is_active: boolean | null;
  doctor_id: string | null;
  doctor_status: 'active' | 'deactivated' | null;
  doctor_accepts_bookings: boolean | null;
  doctor_application_status: 'pending' | 'under_review' | 'approved' | 'rejected' | null;
}

export type PortalAccessResult =
  | { allowed: true; targetPath: string }
  | {
      allowed: false;
      reason:
        | 'unauthenticated'
        | 'profile_missing'
        | 'account_deactivated'
        | 'email_not_verified'
        | 'patient_deactivated'
        | 'doctor_pending'
        | 'doctor_rejected'
        | 'doctor_deactivated'
        | 'wrong_role';
      message: string;
      redirectTo?: string;
    };

/**
 * Canonical role -> portal route mapping matching public.profiles.role CHECK constraint.
 * Note: Help Desk staff use role 'receptionist' (NOT 'helpdesk').
 */
export function getPortalPathForRole(role: UserRole): string {
  switch (role) {
    case 'patient':
      return '/patient';
    case 'doctor':
      return '/doctor';
    case 'receptionist':
      return '/helpdesk';
    case 'admin':
      return '/admin';
  }
}

export function getRoleDisplayName(role: UserRole): string {
  switch (role) {
    case 'patient':
      return 'Patient';
    case 'doctor':
      return 'Doctor';
    case 'receptionist':
      return 'Help Desk';
    case 'admin':
      return 'Administrator';
  }
}

/**
 * Pure UX authorization check for client-side route guards.
 * Security enforcement ALWAYS resides in PostgreSQL RLS and RPC guards.
 */
export function evaluatePortalAccess(
  account: AccountContext | null,
  allowedRoles?: readonly UserRole[],
): PortalAccessResult {
  if (!account) {
    return {
      allowed: false,
      reason: 'unauthenticated',
      message: 'Please sign in to access this portal.',
      redirectTo: '/auth/login',
    };
  }

  if (!account.is_active) {
    return {
      allowed: false,
      reason: 'account_deactivated',
      message:
        'Your account is currently deactivated. Please contact the hospital Help Desk for assistance.',
    };
  }

  if (account.role === 'patient') {
    if (!account.email_verified) {
      return {
        allowed: false,
        reason: 'email_not_verified',
        message: 'Please verify your email address before accessing the Patient Portal.',
      };
    }

    if (account.patient_is_active === false) {
      return {
        allowed: false,
        reason: 'patient_deactivated',
        message:
          'Your patient profile is currently deactivated. Please contact the hospital Help Desk to verify your identity and request reactivation.',
      };
    }

    if (
      account.doctor_application_status === 'pending' ||
      account.doctor_application_status === 'under_review'
    ) {
      if (allowedRoles?.includes('doctor') && !allowedRoles.includes('patient')) {
        return {
          allowed: false,
          reason: 'doctor_pending',
          message:
            'Your doctor onboarding application is still under administrator review. Doctor Portal access is not yet enabled.',
        };
      }
    }

    if (
      account.doctor_application_status === 'rejected' &&
      allowedRoles?.includes('doctor') &&
      !allowedRoles.includes('patient')
    ) {
      return {
        allowed: false,
        reason: 'doctor_rejected',
        message:
          'Your doctor onboarding application was not approved. Please contact hospital administration for details.',
      };
    }
  }

  if (account.role === 'doctor') {
    if (account.doctor_status === null) {
      return {
        allowed: false,
        reason: 'doctor_pending',
        message:
          'Your doctor profile is awaiting administrator approval. Doctor Portal access is not yet enabled.',
      };
    }
    if (account.doctor_status !== 'active') {
      return {
        allowed: false,
        reason: 'doctor_deactivated',
        message:
          'Your doctor account is currently deactivated. Please contact hospital administration for reactivation review.',
      };
    }
  }

  const targetPath = getPortalPathForRole(account.role);

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(account.role)) {
    return {
      allowed: false,
      reason: 'wrong_role',
      message: 'You do not have permission to open that portal.',
      redirectTo: targetPath,
    };
  }

  return { allowed: true, targetPath };
}
