import { z } from 'zod';

const envSchema = z.object({
  VITE_APP_NAME: z.string().min(1).default('MediFlow'),
  VITE_APP_ENV: z.enum(['local', 'development', 'staging', 'production']).default('local'),
  VITE_HOSPITAL_TIMEZONE: z.string().min(1).default('Asia/Kolkata'),
  VITE_SUPABASE_URL: z
    .string()
    .optional()
    .transform((value) => (value && value.trim().length > 0 ? value.trim() : undefined))
    .refine(
      (value) => value === undefined || z.url({ protocol: /^https?$/ }).safeParse(value).success,
      'VITE_SUPABASE_URL must be a valid HTTP(S) URL when provided.',
    ),
  VITE_SUPABASE_ANON_KEY: z
    .string()
    .optional()
    .transform((value) => (value && value.trim().length > 0 ? value.trim() : undefined)),
});

export type AppEnv = z.infer<typeof envSchema>;

/**
 * Parses browser-safe VITE_* environment variables.
 * Never add service-role keys, SMTP/Resend secrets, or DB passwords here.
 */
export function parseEnv(raw: Record<string, string | boolean | undefined>): AppEnv {
  return envSchema.parse(raw);
}

export const env: AppEnv = parseEnv(import.meta.env);
