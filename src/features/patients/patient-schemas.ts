import { z } from 'zod';

const optionalText = (max = 120) =>
  z
    .string()
    .trim()
    .max(max, `Must be ${max} characters or fewer.`)
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined));

const phoneRegex = /^[+\d][\d\s()-]{6,19}$/;
const todayIso = () => new Date().toISOString().slice(0, 10);

export const updatePatientProfileSchema = z.object({
  mobileNumber: z
    .string()
    .trim()
    .min(7, 'Enter a valid mobile number.')
    .max(20, 'Mobile number is too long.')
    .regex(phoneRegex, 'Enter a valid mobile number.'),
  gender: optionalText(40),
  bloodGroup: optionalText(10),
  addressLine1: optionalText(150),
  addressLine2: optionalText(150),
  city: optionalText(80),
  state: optionalText(80),
  postalCode: optionalText(20),
  emergencyContactName: optionalText(120),
  emergencyContactPhone: z
    .string()
    .trim()
    .max(20, 'Emergency contact phone is too long.')
    .optional()
    .refine(
      (value) => !value || phoneRegex.test(value),
      'Enter a valid emergency contact phone number.',
    )
    .transform((value) => (value && value.length > 0 ? value : undefined)),
});

export type UpdatePatientProfileValues = z.infer<typeof updatePatientProfileSchema>;

export const identityChangeRequestSchema = z
  .object({
    fieldName: z.enum(['full_legal_name', 'date_of_birth']),
    requestedValue: z.string().trim().min(1, 'Enter the requested new value.'),
    reason: z
      .string()
      .trim()
      .min(5, 'Please provide a brief reason (at least 5 characters).')
      .max(1000, 'Reason must be 1,000 characters or fewer.'),
    supportingInfo: optionalText(1000),
  })
  .superRefine((data, ctx) => {
    if (data.fieldName === 'full_legal_name') {
      if (data.requestedValue.length < 2 || data.requestedValue.length > 150) {
        ctx.addIssue({
          code: 'custom',
          path: ['requestedValue'],
          message: 'Full legal name must be between 2 and 150 characters.',
        });
      }
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.requestedValue)) {
      ctx.addIssue({
        code: 'custom',
        path: ['requestedValue'],
        message: 'Enter a valid date of birth (YYYY-MM-DD).',
      });
      return;
    }

    if (data.requestedValue > todayIso()) {
      ctx.addIssue({
        code: 'custom',
        path: ['requestedValue'],
        message: 'Date of birth cannot be in the future.',
      });
    }
  });

export type IdentityChangeRequestValues = z.infer<typeof identityChangeRequestSchema>;

export const emailChangeSchema = z.object({
  newEmail: z
    .string()
    .trim()
    .min(1, 'Enter a new email address.')
    .pipe(z.email('Enter a valid email address.')),
});

export type EmailChangeValues = z.infer<typeof emailChangeSchema>;
