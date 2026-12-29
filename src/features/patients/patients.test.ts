import { describe, expect, it } from 'vitest';
import { toSafePatientApiError } from '@/features/patients/patient-api';
import {
  emailChangeSchema,
  identityChangeRequestSchema,
  updatePatientProfileSchema,
} from '@/features/patients/patient-schemas';
import {
  formatDateOfBirth,
  formatPatientAddress,
  type PatientProfile,
} from '@/features/patients/patient-types';

const sampleProfile: PatientProfile = {
  id: '00000000-0000-0000-0000-000000000001',
  patient_code: 'MF-2026-000001',
  full_legal_name: 'Synthetic Patient',
  date_of_birth: '1994-06-15',
  email: 'synthetic@mediflow.invalid',
  mobile_number: '+91 98765 43210',
  gender: 'Female',
  blood_group: 'B+',
  address_line1: '12 MG Road',
  address_line2: null,
  city: 'Bengaluru',
  state: 'Karnataka',
  postal_code: '560001',
  emergency_contact_name: 'Synthetic Contact',
  emergency_contact_phone: '+91 98000 11111',
  is_email_notifications_enabled: true,
  is_active: true,
  account_is_active: true,
  email_verified: true,
  email_verified_at: '2026-12-29T00:00:00Z',
  created_at: '2026-12-29T00:00:00Z',
  updated_at: '2026-12-29T00:00:00Z',
};

describe('Patient profile schemas & helpers', () => {
  it('validates editable contact details and rejects invalid phone numbers', () => {
    const valid = updatePatientProfileSchema.safeParse({
      mobileNumber: '+91 98765 43210',
      addressLine1: '100 Indiranagar',
      city: 'Bengaluru',
      emergencyContactPhone: '',
    });
    expect(valid.success).toBe(true);

    const invalid = updatePatientProfileSchema.safeParse({
      mobileNumber: 'abc',
      emergencyContactPhone: '12',
    });
    expect(invalid.success).toBe(false);
  });

  it('validates legal identity change requests for both name and DOB', () => {
    expect(
      identityChangeRequestSchema.safeParse({
        fieldName: 'full_legal_name',
        requestedValue: 'Corrected Synthetic Name',
        reason: 'Spelling correction on registration',
      }).success,
    ).toBe(true);

    expect(
      identityChangeRequestSchema.safeParse({
        fieldName: 'date_of_birth',
        requestedValue: '2999-01-01',
        reason: 'Updating date of birth',
      }).success,
    ).toBe(false);

    expect(
      identityChangeRequestSchema.safeParse({
        fieldName: 'full_legal_name',
        requestedValue: 'Valid Name',
        reason: 'no',
      }).success,
    ).toBe(false);
  });

  it('validates email change input', () => {
    expect(emailChangeSchema.safeParse({ newEmail: 'new@mediflow.invalid' }).success).toBe(true);
    expect(emailChangeSchema.safeParse({ newEmail: 'invalid-email' }).success).toBe(false);
  });

  it('formats patient address and date of birth cleanly', () => {
    expect(formatPatientAddress(sampleProfile)).toBe('12 MG Road, Bengaluru, Karnataka, 560001');
    expect(
      formatPatientAddress({
        ...sampleProfile,
        address_line1: null,
        address_line2: null,
        city: null,
        state: null,
        postal_code: null,
      }),
    ).toBeNull();
    expect(formatDateOfBirth('1994-06-15')).toContain('1994');
  });

  it('maps database errors to safe user-facing messages', () => {
    expect(toSafePatientApiError('DUPLICATE_REQUEST: pending')).toMatch(/already have a pending/i);
    expect(toSafePatientApiError('ACCOUNT_DEACTIVATED: inactive')).toMatch(/deactivated/i);
    expect(toSafePatientApiError('VALIDATION_ERROR: Invalid mobile number.')).toBe(
      'Invalid mobile number.',
    );
    expect(toSafePatientApiError('internal postgres detail xyz')).not.toContain('postgres');
  });
});
