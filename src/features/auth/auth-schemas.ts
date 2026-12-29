import { z } from 'zod';

const optionalText = (max = 120) =>
  z
    .string()
    .trim()
    .max(max, `Must be ${max} characters or fewer.`)
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined));

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Email is required.')
    .pipe(z.email('Enter a valid email address.')),
  password: z.string().min(1, 'Password is required.'),
});

export type LoginFormValues = z.infer<typeof loginSchema>;

export const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters.')
  .max(128, 'Password must be 128 characters or fewer.')
  .regex(/[A-Za-z]/, 'Password must include at least one letter.')
  .regex(/\d/, 'Password must include at least one number.');

const todayIso = () => new Date().toISOString().slice(0, 10);

export const patientRegistrationSchema = z
  .object({
    fullLegalName: z
      .string()
      .trim()
      .min(2, 'Full legal name is required.')
      .max(150, 'Full legal name must be 150 characters or fewer.'),
    dateOfBirth: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date of birth (YYYY-MM-DD).')
      .refine((value) => value <= todayIso(), 'Date of birth cannot be in the future.'),
    email: z
      .string()
      .trim()
      .min(1, 'Email is required.')
      .pipe(z.email('Enter a valid email address.')),
    mobileNumber: z
      .string()
      .trim()
      .min(7, 'Enter a valid mobile number.')
      .max(20, 'Mobile number is too long.')
      .regex(/^[+\d][\d\s()-]{6,19}$/, 'Enter a valid mobile number.'),
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'Please confirm your password.'),
    gender: optionalText(40),
    bloodGroup: optionalText(10),
    addressLine1: optionalText(150),
    addressLine2: optionalText(150),
    city: optionalText(80),
    state: optionalText(80),
    postalCode: optionalText(20),
    emergencyContactName: optionalText(120),
    emergencyContactPhone: optionalText(20),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

export type PatientRegistrationValues = z.infer<typeof patientRegistrationSchema>;

export const forgotPasswordSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Email is required.')
    .pipe(z.email('Enter a valid email address.')),
});

export type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'Please confirm your new password.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;
