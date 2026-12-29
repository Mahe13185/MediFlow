import { describe, expect, it } from 'vitest';
import { parseEnv } from '@/lib/env';
import { createSupabaseClient } from '@/lib/supabase';

describe('createSupabaseClient', () => {
  it('returns null when Supabase env vars are not configured', () => {
    const config = parseEnv({});
    expect(createSupabaseClient(config)).toBeNull();
  });

  it('returns a client instance when public URL and anon key are provided', () => {
    const config = parseEnv({
      VITE_SUPABASE_URL: 'https://example-project.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'public-anon-placeholder',
    });

    const client = createSupabaseClient(config);
    expect(client).not.toBeNull();
  });
});
