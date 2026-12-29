import { describe, expect, it } from 'vitest';
import {
  forgotPasswordSchema,
  loginSchema,
  patientRegistrationSchema,
  resetPasswordSchema,
} from '@/features/auth/auth-schemas';
import {
  evaluatePortalAccess,
  getPortalPathForRole,
  type AccountContext,
} from '@/features/auth/auth-types';

const baseAccount: AccountContext = {
  id: '00000000-0000-0000-0000-000000000001',
  role: 'patient',
  email: 'pat@mediflow.invalid',
  full_name: 'Synthetic Patient',
  phone: '9000000000',
  is_active: true,
  email_verified: true,
  email_verified_at: '2026-12-29T00:00:00Z',
  patient_id: '00000000-0000-0000-0000-000000000002',
  patient_code: 'MF-2026-000001',
  patient_is_active: true,
  doctor_id: null,
  doctor_status: null,
  doctor_accepts_bookings: null,
  doctor_application_status: null,
};

describe('auth role routing & access evaluation', () => {
  it('maps canonical DB roles including receptionist -> /helpdesk', () => {
    expect(getPortalPathForRole('patient')).toBe('/patient');
    expect(getPortalPathForRole('doctor')).toBe('/doctor');
    expect(getPortalPathForRole('receptionist')).toBe('/helpdesk');
    expect(getPortalPathForRole('admin')).toBe('/admin');
  });

  it('redirects unauthenticated callers to /auth/login', () => {
    const result = evaluatePortalAccess(null, ['patient']);
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.reason).toBe('unauthenticated');
      expect(result.redirectTo).toBe('/auth/login');
    }
  });

  it('blocks deactivated accounts across roles', () => {
    const result = evaluatePortalAccess({ ...baseAccount, is_active: false }, ['patient']);
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.reason).toBe('account_deactivated');
    }
  });

  it('blocks unverified and deactivated patients', () => {
    const unverified = evaluatePortalAccess({ ...baseAccount, email_verified: false }, ['patient']);
    expect(unverified.allowed).toBe(false);
    if (!unverified.allowed) expect(unverified.reason).toBe('email_not_verified');

    const inactive = evaluatePortalAccess({ ...baseAccount, patient_is_active: false }, [
      'patient',
    ]);
    expect(inactive.allowed).toBe(false);
    if (!inactive.allowed) expect(inactive.reason).toBe('patient_deactivated');
  });

  it('blocks pending, rejected, and deactivated doctor access', () => {
    const pendingApp = evaluatePortalAccess(
      { ...baseAccount, doctor_application_status: 'pending' },
      ['doctor'],
    );
    expect(pendingApp.allowed).toBe(false);
    if (!pendingApp.allowed) expect(pendingApp.reason).toBe('doctor_pending');

    const rejectedApp = evaluatePortalAccess(
      { ...baseAccount, doctor_application_status: 'rejected' },
      ['doctor'],
    );
    expect(rejectedApp.allowed).toBe(false);
    if (!rejectedApp.allowed) expect(rejectedApp.reason).toBe('doctor_rejected');

    const deactivatedDoc = evaluatePortalAccess(
      {
        ...baseAccount,
        role: 'doctor',
        doctor_id: 'd1',
        doctor_status: 'deactivated',
        doctor_accepts_bookings: false,
      },
      ['doctor'],
    );
    expect(deactivatedDoc.allowed).toBe(false);
    if (!deactivatedDoc.allowed) expect(deactivatedDoc.reason).toBe('doctor_deactivated');
  });

  it('blocks patient from accessing doctor or admin portals and redirects to /patient', () => {
    const docAttempt = evaluatePortalAccess(baseAccount, ['doctor']);
    expect(docAttempt.allowed).toBe(false);
    if (!docAttempt.allowed) {
      expect(docAttempt.reason).toBe('wrong_role');
      expect(docAttempt.redirectTo).toBe('/patient');
    }

    const adminAttempt = evaluatePortalAccess(baseAccount, ['admin']);
    expect(adminAttempt.allowed).toBe(false);
    if (!adminAttempt.allowed) {
      expect(adminAttempt.reason).toBe('wrong_role');
      expect(adminAttempt.redirectTo).toBe('/patient');
    }
  });
});

describe('auth Zod validation schemas', () => {
  it('validates login and recovery inputs', () => {
    expect(loginSchema.safeParse({ email: 'bad', password: 'x' }).success).toBe(false);
    expect(loginSchema.safeParse({ email: 'a@example.com', password: 'pw' }).success).toBe(true);
    expect(forgotPasswordSchema.safeParse({ email: 'a@example.com' }).success).toBe(true);
    expect(
      resetPasswordSchema.safeParse({ password: 'Password123', confirmPassword: 'Password124' })
        .success,
    ).toBe(false);
  });

  it('validates required patient registration fields and password confirmation', () => {
    const valid = patientRegistrationSchema.safeParse({
      fullLegalName: 'Aarav Synthetic',
      dateOfBirth: '1994-06-15',
      email: 'aarav@example.com',
      mobileNumber: '+91 98765 43210',
      password: 'Password123',
      confirmPassword: 'Password123',
    });
    expect(valid.success).toBe(true);

    const futureDob = patientRegistrationSchema.safeParse({
      fullLegalName: 'Future User',
      dateOfBirth: '2999-01-01',
      email: 'future@example.com',
      mobileNumber: '9876543210',
      password: 'Password123',
      confirmPassword: 'Password123',
    });
    expect(futureDob.success).toBe(false);

    const weakPw = patientRegistrationSchema.safeParse({
      fullLegalName: 'Weak Pw',
      dateOfBirth: '1994-06-15',
      email: 'weak@example.com',
      mobileNumber: '9876543210',
      password: 'short',
      confirmPassword: 'short',
    });
    expect(weakPw.success).toBe(false);
  });
});
