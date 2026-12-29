import { describe, expect, it } from 'vitest';
import {
  appointmentBadgeVariant,
  formatAppointmentStatusLabel,
  toSafeAppointmentError,
} from '@/features/appointments/appointments-api';

describe('Appointments helpers & error translation', () => {
  it('formats canonical appointment statuses cleanly', () => {
    expect(formatAppointmentStatusLabel('confirmed')).toBe('Confirmed');
    expect(formatAppointmentStatusLabel('checked_in')).toBe('Checked in');
    expect(formatAppointmentStatusLabel('in_consultation')).toBe('In consultation');
    expect(formatAppointmentStatusLabel('completed')).toBe('Completed');
    expect(formatAppointmentStatusLabel('cancelled')).toBe('Cancelled');
    expect(formatAppointmentStatusLabel('no_show')).toBe('No-show');
    expect(formatAppointmentStatusLabel('rescheduled')).toBe('Rescheduled');
  });

  it('maps statuses to expected badge variants', () => {
    expect(appointmentBadgeVariant('confirmed')).toBe('accent');
    expect(appointmentBadgeVariant('checked_in')).toBe('info');
    expect(appointmentBadgeVariant('in_consultation')).toBe('warning');
    expect(appointmentBadgeVariant('completed')).toBe('mint');
    expect(appointmentBadgeVariant('cancelled')).toBe('destructive');
  });

  it('translates database errors into safe user-facing copy', () => {
    expect(toSafeAppointmentError('SLOT_UNAVAILABLE: taken')).toMatch(/no longer available/i);
    expect(toSafeAppointmentError('no_overlapping_patient_appointments')).toMatch(
      /already have another confirmed/i,
    );
    expect(toSafeAppointmentError('CUTOFF_PASSED: within 6 hours')).toMatch(/6 hours/i);
    expect(toSafeAppointmentError('RESCHEDULE_LIMIT_REACHED: max 2')).toMatch(/2 patient/i);
    expect(toSafeAppointmentError('raw postgres internal')).not.toContain('postgres');
  });
});
