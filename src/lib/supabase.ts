import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env, type AppEnv } from '@/lib/env';
import type { Database } from '@/types/database.types';

export type TypedSupabaseClient = SupabaseClient<Database>;

/**
 * Creates a typed, browser-safe Supabase client using ONLY the public URL and anon key.
 * Never pass a service-role key to the frontend bundle.
 * Returns null when Supabase environment variables are not configured yet (e.g., local UI work).
 *
 * Authentication workflows will be implemented in Phase 4.
 */
export function createSupabaseClient(config: AppEnv = env): TypedSupabaseClient | null {
  if (!config.VITE_SUPABASE_URL || !config.VITE_SUPABASE_ANON_KEY) {
    return null;
  }

  return createClient<Database>(config.VITE_SUPABASE_URL, config.VITE_SUPABASE_ANON_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
}

export const supabase: TypedSupabaseClient | null = createSupabaseClient();
