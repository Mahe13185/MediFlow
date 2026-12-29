import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  AuthContext,
  type AuthActionResult,
  type AuthContextValue,
} from '@/features/auth/auth-context';
import type { PatientRegistrationValues } from '@/features/auth/auth-schemas';
import type { AccountContext } from '@/features/auth/auth-types';
import { supabase } from '@/lib/supabase';

function parseAccountContext(raw: unknown): AccountContext | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj['id'] !== 'string' || typeof obj['role'] !== 'string') {
    return null;
  }
  return raw as AccountContext;
}

async function fetchAccountContext(): Promise<AccountContext | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('get_my_account_context');
  if (error) {
    console.error('Unable to load account context.');
    return null;
  }
  return parseAccountContext(data);
}

/**
 * Safe auth error translator — prevents account enumeration and internal error leakage.
 */
function toSafeAuthError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes('invalid login credentials')) {
    return 'Incorrect email or password.';
  }
  if (normalized.includes('email not confirmed')) {
    return 'Please verify your email address before signing in.';
  }
  if (normalized.includes('rate limit') || normalized.includes('too many requests')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (normalized.includes('already registered') || normalized.includes('already exists')) {
    return 'An account with this email could not be created. Try signing in or resetting your password.';
  }
  if (normalized.includes('password')) {
    return 'Password does not meet security requirements.';
  }
  return 'Authentication request could not be completed. Please try again.';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [account, setAccount] = useState<AccountContext | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(supabase !== null);
  const [isRecoveryMode, setIsRecoveryMode] = useState<boolean>(false);
  const mountedRef = useRef(true);

  const loadAccountForSession = useCallback(async (nextSession: Session | null) => {
    if (!nextSession?.user) {
      if (mountedRef.current) {
        setAccount(null);
      }
      return null;
    }

    const ctx = await fetchAccountContext();
    if (mountedRef.current) {
      setAccount(ctx);
    }
    return ctx;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const client = supabase;
    if (!client) {
      setIsLoading(false);
      return;
    }

    let initialized = false;

    const initialize = async () => {
      try {
        const { data } = await client.auth.getSession();
        if (!mountedRef.current) return;
        setSession(data.session);
        setUser(data.session?.user ?? null);
        await loadAccountForSession(data.session);
      } finally {
        if (mountedRef.current) {
          initialized = true;
          setIsLoading(false);
        }
      }
    };

    void initialize();

    const { data: subscription } = client.auth.onAuthStateChange((event, nextSession) => {
      if (!mountedRef.current) return;

      if (event === 'PASSWORD_RECOVERY') {
        setIsRecoveryMode(true);
      } else if (event === 'SIGNED_OUT') {
        setIsRecoveryMode(false);
      }

      setSession(nextSession);
      setUser(nextSession?.user ?? null);

      // Avoid blocking Supabase auth callback stack; fetch authoritative DB context asynchronously.
      // Do NOT toggle global isLoading on background token refreshes or profile/email updates,
      // otherwise ProtectedRoute unmounts the active page and wipes in-progress form feedback.
      if (initialized) {
        const shouldShowGlobalLoader =
          Boolean(nextSession?.user) && event !== 'TOKEN_REFRESHED' && event !== 'USER_UPDATED';
        if (shouldShowGlobalLoader) {
          setIsLoading(true);
        }
        void loadAccountForSession(nextSession).finally(() => {
          if (shouldShowGlobalLoader && mountedRef.current) {
            setIsLoading(false);
          }
        });
      }
    });

    return () => {
      mountedRef.current = false;
      subscription.subscription.unsubscribe();
    };
  }, [loadAccountForSession]);

  const refreshAccount = useCallback(async () => {
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    return loadAccountForSession(data.session);
  }, [loadAccountForSession]);

  const requestEmailChange = useCallback(async (newEmail: string): Promise<AuthActionResult> => {
    if (!supabase) {
      return { ok: false, error: 'Authentication service is not configured.' };
    }

    const normalized = newEmail.trim().toLowerCase();
    const redirectTo = `${window.location.origin}/auth/callback?flow=email_change`;
    const { error } = await supabase.auth.updateUser(
      { email: normalized },
      { emailRedirectTo: redirectTo },
    );

    if (error) {
      const msg = error.message.toLowerCase();
      if (msg.includes('rate limit') || msg.includes('too many requests')) {
        return { ok: false, error: toSafeAuthError(error.message) };
      }
      if (msg.includes('already') || msg.includes('exists') || msg.includes('invalid')) {
        return {
          ok: false,
          error:
            'This email address could not be used. Enter a valid, unused email address and try again.',
        };
      }
      return {
        ok: false,
        error: 'Email change request could not be completed. Please try again.',
      };
    }

    return { ok: true, needsEmailVerification: true };
  }, []);

  const signIn = useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      if (!supabase) {
        return { ok: false, error: 'Authentication service is not configured.' };
      }
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (error || !data.session) {
        return {
          ok: false,
          error: toSafeAuthError(error?.message ?? 'Invalid login credentials'),
        };
      }

      setSession(data.session);
      setUser(data.session.user);
      const ctx = await loadAccountForSession(data.session);
      return { ok: true, account: ctx };
    },
    [loadAccountForSession],
  );

  const registerPatient = useCallback(
    async (values: PatientRegistrationValues): Promise<AuthActionResult> => {
      if (!supabase) {
        return { ok: false, error: 'Authentication service is not configured.' };
      }

      const redirectUrl = `${window.location.origin}/auth/callback`;
      const { data, error } = await supabase.auth.signUp({
        email: values.email.trim().toLowerCase(),
        password: values.password,
        options: {
          emailRedirectTo: redirectUrl,
          // Note: NEVER pass a role field. DB trigger unconditionally assigns 'patient'.
          data: {
            full_name: values.fullLegalName,
            date_of_birth: values.dateOfBirth,
            phone: values.mobileNumber,
            gender: values.gender ?? null,
            blood_group: values.bloodGroup ?? null,
            address_line1: values.addressLine1 ?? null,
            address_line2: values.addressLine2 ?? null,
            city: values.city ?? null,
            state: values.state ?? null,
            postal_code: values.postalCode ?? null,
            emergency_contact_name: values.emergencyContactName ?? null,
            emergency_contact_phone: values.emergencyContactPhone ?? null,
          },
        },
      });

      if (error) {
        return { ok: false, error: toSafeAuthError(error.message) };
      }

      // Supabase returns empty identities array for duplicate confirmed emails when enumeration protection is active
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        return {
          ok: false,
          error:
            'An account with this email could not be created. Try signing in or resetting your password.',
        };
      }

      if (data.session) {
        setSession(data.session);
        setUser(data.session.user);
        const ctx = await loadAccountForSession(data.session);
        return { ok: true, needsEmailVerification: false, account: ctx };
      }

      return { ok: true, needsEmailVerification: true };
    },
    [loadAccountForSession],
  );

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    if (mountedRef.current) {
      setSession(null);
      setUser(null);
      setAccount(null);
      setIsRecoveryMode(false);
    }
  }, []);

  const requestPasswordReset = useCallback(async (email: string): Promise<AuthActionResult> => {
    if (!supabase) {
      return { ok: false, error: 'Authentication service is not configured.' };
    }

    const redirectTo = `${window.location.origin}/auth/reset-password`;
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo,
    });

    if (error && error.message.toLowerCase().includes('rate limit')) {
      return { ok: false, error: toSafeAuthError(error.message) };
    }

    // Always return generic success to prevent account email enumeration
    return { ok: true };
  }, []);

  const updatePassword = useCallback(async (newPassword: string): Promise<AuthActionResult> => {
    if (!supabase) {
      return { ok: false, error: 'Authentication service is not configured.' };
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      return { ok: false, error: toSafeAuthError(error.message) };
    }

    if (mountedRef.current) {
      setIsRecoveryMode(false);
    }
    return { ok: true };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      isConfigured: supabase !== null,
      isLoading,
      isRecoveryMode,
      session,
      user,
      account,
      signIn,
      registerPatient,
      signOut,
      requestPasswordReset,
      updatePassword,
      requestEmailChange,
      refreshAccount,
    }),
    [
      isLoading,
      isRecoveryMode,
      session,
      user,
      account,
      signIn,
      registerPatient,
      signOut,
      requestPasswordReset,
      updatePassword,
      requestEmailChange,
      refreshAccount,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
