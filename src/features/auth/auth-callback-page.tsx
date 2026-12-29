import { Link, Navigate } from 'react-router-dom';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AuthShell } from '@/features/auth/auth-shell';
import { evaluatePortalAccess } from '@/features/auth/auth-types';
import { useAuth } from '@/features/auth/use-auth';

export function AuthCallbackPage() {
  const { isLoading, user, account } = useAuth();

  if (isLoading) {
    return (
      <AuthShell title="Completing verification" subtitle="Confirming your MediFlow account…">
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>Please wait…</span>
        </div>
      </AuthShell>
    );
  }

  if (user && account) {
    const access = evaluatePortalAccess(account);
    if (access.allowed) {
      return <Navigate to={access.targetPath} replace />;
    }
  }

  return (
    <AuthShell
      title="Email verification"
      subtitle="Your email link has been processed. Sign in to access your MediFlow portal."
    >
      <div className="flex flex-col items-center text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-primary">
          <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
        </div>
        <Button asChild className="w-full">
          <Link to="/auth/login">Sign in to MediFlow</Link>
        </Button>
      </div>
    </AuthShell>
  );
}
