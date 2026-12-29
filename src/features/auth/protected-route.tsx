import type { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { LogOut, ShieldAlert } from 'lucide-react';
import { RouteFallback } from '@/app/components/route-fallback';
import { Button } from '@/components/ui/button';
import { evaluatePortalAccess } from '@/features/auth/auth-types';
import { useAuth } from '@/features/auth/use-auth';
import type { UserRole } from '@/types';

interface ProtectedRouteProps {
  allowedRoles: readonly UserRole[];
  children: ReactNode;
}

/**
 * UX route guard for MediFlow portals.
 * NOTE: Server-side security is ALWAYS enforced by PostgreSQL RLS and hardened RPCs.
 */
export function ProtectedRoute({ allowedRoles, children }: ProtectedRouteProps) {
  const { isLoading, isConfigured, account, user, signOut } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <RouteFallback />;
  }

  if (!isConfigured) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center px-6 py-20 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-secondary text-primary">
          <ShieldAlert className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-bold text-primary">Supabase not configured</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local to sign in and access
          protected portals.
        </p>
        <Button asChild className="mt-6" variant="outline">
          <Link to="/">Return home</Link>
        </Button>
      </div>
    );
  }

  if (!user || !account) {
    return <Navigate to="/auth/login" replace state={{ from: location.pathname }} />;
  }

  const access = evaluatePortalAccess(account, allowedRoles);

  if (!access.allowed) {
    if (access.reason === 'wrong_role' && access.redirectTo) {
      return <Navigate to={access.redirectTo} replace />;
    }

    return (
      <div className="mx-auto flex min-h-[70vh] max-w-lg flex-col items-center justify-center px-6 py-16 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[#fef4e6] text-[#8a3a06]">
          <ShieldAlert className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-bold text-primary">Access restricted</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{access.message}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button asChild variant="outline">
            <Link to="/">Return home</Link>
          </Button>
          <Button type="button" onClick={() => void signOut()}>
            <LogOut className="h-4 w-4" />
            Sign out
          </Button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
