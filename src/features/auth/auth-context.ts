import { createContext } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import type { AccountContext } from '@/features/auth/auth-types';
import type { PatientRegistrationValues } from '@/features/auth/auth-schemas';

export interface AuthActionResult {
  ok: boolean;
  error?: string;
  needsEmailVerification?: boolean;
  account?: AccountContext | null;
}

export interface AuthContextValue {
  isConfigured: boolean;
  isLoading: boolean;
  isRecoveryMode: boolean;
  session: Session | null;
  user: User | null;
  account: AccountContext | null;
  signIn: (email: string, password: string) => Promise<AuthActionResult>;
  registerPatient: (values: PatientRegistrationValues) => Promise<AuthActionResult>;
  signOut: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<AuthActionResult>;
  updatePassword: (newPassword: string) => Promise<AuthActionResult>;
  requestEmailChange: (newEmail: string) => Promise<AuthActionResult>;
  refreshAccount: () => Promise<AccountContext | null>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
