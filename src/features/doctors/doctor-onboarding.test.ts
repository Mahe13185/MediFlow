import { describe, expect, it } from 'vitest';
import {
  doctorApplicationSchema,
  doctorReviewApprovalSchema,
  doctorReviewRejectionSchema,
  normalizeRegistrationNumber,
  toSafeOnboardingError,
} from '@/features/doctors/doctor-onboarding-api';

describe('Doctor onboarding schemas & helpers', () => {
  it('validates complete application payloads and rejects invalid fields', () => {
    const valid = doctorApplicationSchema.safeParse({
      fullName: 'Dr. Ananya Rao',
      email: 'dr.ananya@mediflow.invalid',
      phone: '+91 98765 43210',
      departmentId: '11111111-1111-1111-1111-111111111111',
      specialty: 'Cardiology',
      qualifications: 'MBBS, MD, DM',
      licenseNumber: 'kmc-12345',
      experienceYears: 8,
      bio: 'Non-invasive cardiology specialist.',
    });
    expect(valid.success).toBe(true);

    const invalid = doctorApplicationSchema.safeParse({
      fullName: 'A',
      email: 'bad-email',
      phone: '12',
      departmentId: '',
      specialty: 'C',
      qualifications: 'X',
      licenseNumber: '12',
      experienceYears: -2,
    });
    expect(invalid.success).toBe(false);
  });

  it('normalizes medical registration numbers cleanly', () => {
    expect(normalizeRegistrationNumber('  kmc   12345  ')).toBe('KMC 12345');
  });

  it('requires a meaningful rejection reason and allows optional approval note', () => {
    expect(doctorReviewRejectionSchema.safeParse('no').success).toBe(false);
    expect(
      doctorReviewRejectionSchema.safeParse('Missing verifiable state council registration.')
        .success,
    ).toBe(true);
    expect(doctorReviewApprovalSchema.safeParse('').success).toBe(true);
  });

  it('maps database errors without leaking applicant details or internals', () => {
    expect(toSafeOnboardingError('DUPLICATE_APPLICATION: conflict')).toMatch(
      /cannot be submitted right now/i,
    );
    expect(toSafeOnboardingError('RATE_LIMITED: too many')).toMatch(/wait and try again/i);
    expect(toSafeOnboardingError('ALREADY_REVIEWED: done')).toMatch(/already been reviewed/i);
    expect(toSafeOnboardingError('FORBIDDEN: admin only')).toMatch(/active Admin/i);
    expect(toSafeOnboardingError('postgres secret detail')).not.toContain('postgres');
  });
});
