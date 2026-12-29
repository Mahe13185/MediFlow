import { describe, expect, it } from 'vitest';
import {
  doctorCredentialRequestSchema,
  doctorProfileUpdateSchema,
  formatTimeShort,
  toSafeDoctorMgmtError,
} from '@/features/doctors/doctor-management-api';

describe('Doctor management schemas & helpers', () => {
  it('validates allowed doctor profile updates and appointment durations', () => {
    expect(
      doctorProfileUpdateSchema.safeParse({
        phone: '+91 98765 43210',
        bio: 'Senior cardiologist.',
        experienceYears: 12,
        offeredDurations: [15, 30],
      }).success,
    ).toBe(true);

    expect(
      doctorProfileUpdateSchema.safeParse({
        phone: '12',
        experienceYears: 12,
        offeredDurations: [],
      }).success,
    ).toBe(false);
  });

  it('validates credential change request reason length', () => {
    expect(
      doctorCredentialRequestSchema.safeParse({
        proposedSpecialty: 'Electrophysiology',
        reason: 'Completed fellowship.',
      }).success,
    ).toBe(true);

    expect(
      doctorCredentialRequestSchema.safeParse({
        proposedSpecialty: 'Electrophysiology',
        reason: 'no',
      }).success,
    ).toBe(false);
  });

  it('formats times and translates errors safely', () => {
    expect(formatTimeShort('09:30:00')).toBe('09:30');
    expect(toSafeDoctorMgmtError('SCHEDULE_CONFLICT: 1 existing confirmed')).toMatch(/1 existing/i);
    expect(toSafeDoctorMgmtError('SCHEDULE_OVERLAP: overlap')).toMatch(/overlaps/i);
    expect(toSafeDoctorMgmtError('LEAVE_OVERLAP: overlap')).toMatch(/already overlaps/i);
    expect(toSafeDoctorMgmtError('ALREADY_REVIEWED: done')).toMatch(/already been reviewed/i);
    expect(toSafeDoctorMgmtError('internal postgres detail')).not.toContain('postgres');
  });
});
