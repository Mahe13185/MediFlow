import { describe, expect, it } from 'vitest';
import {
  hospitalSettingsSchema,
  toSafeAdminError,
  walkinPatientSchema,
} from '@/features/admin/admin-api';

describe('Phase 10 Admin & Help Desk validation', () => {
  it('allows walk-in patient without email when mobile is valid', () => {
    const parsed = walkinPatientSchema.safeParse({
      fullLegalName: 'Meera Synthetic',
      dateOfBirth: '1990-02-14',
      mobileNumber: '+91 98765 43210',
      email: '',
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects walk-in patient with missing/short mobile or invalid email', () => {
    expect(
      walkinPatientSchema.safeParse({
        fullLegalName: 'Test',
        dateOfBirth: '1990-02-14',
        mobileNumber: '123',
      }).success,
    ).toBe(false);

    expect(
      walkinPatientSchema.safeParse({
        fullLegalName: 'Test',
        dateOfBirth: '1990-02-14',
        mobileNumber: '9876543210',
        email: 'not-an-email',
      }).success,
    ).toBe(false);
  });

  it('validates hospital operating hours ordering and maps safe errors', () => {
    expect(
      hospitalSettingsSchema.safeParse({
        hospitalName: 'MediFlow',
        openDaysOfWeek: [1, 2, 3],
        operatingStartTime: '18:00',
        operatingEndTime: '09:00',
        minBookingLeadMinutes: 60,
        maxBookingHorizonDays: 30,
        slotGridMinutes: 15,
        defaultBufferMinutes: 10,
        patientChangeCutoffHours: 6,
        maxPatientReschedules: 2,
        maxDocumentSizeMb: 10,
        doctorPostConsultAccessDays: null,
      }).success,
    ).toBe(false);

    expect(toSafeAdminError('DUPLICATE_PATIENT: Already exists.')).toBe('Already exists.');
    expect(toSafeAdminError('FORBIDDEN: Not allowed')).toBe(
      'You do not have permission to perform this action.',
    );
  });
});
