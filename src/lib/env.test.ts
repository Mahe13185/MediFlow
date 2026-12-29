import { describe, expect, it } from 'vitest';
import { parseEnv } from '@/lib/env';

describe('parseEnv', () => {
  it('applies safe defaults when optional variables are blank', () => {
    const parsed = parseEnv({
      VITE_SUPABASE_URL: '   ',
      VITE_SUPABASE_ANON_KEY: '',
    });

    expect(parsed.VITE_APP_NAME).toBe('MediFlow');
    expect(parsed.VITE_APP_ENV).toBe('local');
    expect(parsed.VITE_HOSPITAL_TIMEZONE).toBe('Asia/Kolkata');
    expect(parsed.VITE_SUPABASE_URL).toBeUndefined();
    expect(parsed.VITE_SUPABASE_ANON_KEY).toBeUndefined();
  });

  it('rejects malformed or non-HTTP(S) Supabase URLs', () => {
    expect(() =>
      parseEnv({
        VITE_SUPABASE_URL: 'not-a-url',
      }),
    ).toThrow();

    expect(() =>
      parseEnv({
        VITE_SUPABASE_URL: 'javascript:alert(1)',
      }),
    ).toThrow();

    expect(() =>
      parseEnv({
        VITE_SUPABASE_URL: 'ftp://example-project.supabase.co',
      }),
    ).toThrow();
  });

  it('rejects unsupported VITE_APP_ENV values', () => {
    expect(() =>
      parseEnv({
        VITE_APP_ENV: 'qa',
      }),
    ).toThrow();
  });

  it('accepts valid HTTPS Supabase URLs', () => {
    const parsed = parseEnv({
      VITE_APP_ENV: 'staging',
      VITE_SUPABASE_URL: 'https://example-project.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'anon-placeholder-token',
    });

    expect(parsed.VITE_APP_ENV).toBe('staging');
    expect(parsed.VITE_SUPABASE_URL).toBe('https://example-project.supabase.co');
  });
});
