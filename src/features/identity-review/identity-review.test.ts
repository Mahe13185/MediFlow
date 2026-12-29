import { describe, expect, it } from 'vitest';
import {
  approvalCommentSchema,
  formatShortRequestId,
  rejectionCommentSchema,
  toSafeReviewError,
} from '@/features/identity-review/identity-review-api';

describe('Identity review schemas & helpers', () => {
  it('requires a meaningful rejection comment', () => {
    expect(rejectionCommentSchema.safeParse('').success).toBe(false);
    expect(rejectionCommentSchema.safeParse('no').success).toBe(false);
    expect(
      rejectionCommentSchema.safeParse('Document spelling did not match request.').success,
    ).toBe(true);
  });

  it('allows empty optional approval comment', () => {
    expect(approvalCommentSchema.safeParse('').success).toBe(true);
    expect(approvalCommentSchema.safeParse('Verified in person at reception.').success).toBe(true);
  });

  it('formats short request IDs and translates errors safely', () => {
    expect(formatShortRequestId('12345678-abcd-ef01-2345-67890abcdef0')).toBe('12345678');
    expect(toSafeReviewError('ALREADY_REVIEWED: done')).toMatch(/already been reviewed/i);
    expect(toSafeReviewError('FORBIDDEN: Reviewers cannot approve or reject their own')).toMatch(
      /cannot review your own/i,
    );
    expect(toSafeReviewError('ACCOUNT_DEACTIVATED: inactive')).toMatch(/inactive/i);
    expect(toSafeReviewError('VALIDATION_ERROR: Need comment.')).toBe('Need comment.');
    expect(toSafeReviewError('raw postgres internal string')).not.toContain('postgres');
  });
});
