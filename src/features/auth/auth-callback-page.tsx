import { useEffect, useMemo } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Loader2, MailCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AuthShell } from '@/features/auth/auth-shell';
import { evaluatePortalAccess } from '@/features/auth/auth-types';
import { useAuth } from '@/features/auth/use-auth';

interface CallbackParams {
  error: string | null;
  errorCode: string | null;
  message: string | null;
  isEmailChangeFlow: boolean;
}

function parseCallbackParams(search: string, hash: string): CallbackParams {
  const searchParams = new URLSearchParams(search);
  const hashString = hash.startsWith('#') ? hash.slice(1) : hash;
  const hashParams = new URLSearchParams(hashString);

  const error = searchParams.get('error') ?? hashParams.get('error');
  const errorCode = searchParams.get('error_code') ?? hashParams.get('error_code');
  const message = searchParams.get('message') ?? hashParams.get('message');
  const flow = searchParams.get('flow') ?? hashParams.get('flow');
  const type = searchParams.get('type') ?? hashParams.get('type');
  const isEmailChangeFlow =
    flow === 'email_change' ||
    type === 'email_change' ||
    Boolean(message && message.toLowerCase().includes('email'));

  return { error, errorCode, message, isEmailChangeFlow };
}

function toSafeLinkErrorMessage(errorCode: string | null): string {
  if (errorCode === 'otp_expired') {
    return 'This verification link has expired or has already been used. Please request a new link.';
  }
  return 'This verification link is invalid or could not be processed. Please request a new link.';
}

export function AuthCallbackPage() {
  const { isLoading, user, account, refreshAccount } = useAuth();
  const location = useLocation();

  const params = useMemo(
    () => parseCallbackParams(location.search, location.hash),
    [location.search, location.hash],
  );

  // Ensure profile/account context reflects any updated email or email_verified_at after callback
  useEffect(() => {
    if (!isLoading && user && !params.error) {
      void refreshAccount();
    }
  }, [isLoading, user, params.error, refreshAccount]);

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

  if (params.error) {
    return (
      <AuthShell
        title="Verification link expired"
        subtitle="We could not verify this link. No changes were applied."
      >
        <div className="flex flex-col items-center space-y-5 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#fef1f0] text-[#9b1c1c]">
            <AlertCircle className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground" role="alert">
            {toSafeLinkErrorMessage(params.errorCode)}
          </p>
          <div className="flex w-full flex-col gap-2">
            {user && account?.role === 'patient' ? (
              <Button asChild className="w-full">
                <Link to="/patient/profile">Return to profile settings</Link>
              </Button>
            ) : null}
            <Button
              asChild
              variant={user && account?.role === 'patient' ? 'outline' : 'default'}
              className="w-full"
            >
              <Link to="/auth/login">Sign in to MediFlow</Link>
            </Button>
          </div>
        </div>
      </AuthShell>
    );
  }

  if (params.message) {
    return (
      <AuthShell
        title="Confirmation step recorded"
        subtitle="Follow any remaining verification instructions sent to your email."
      >
        <div className="flex flex-col items-center space-y-5 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-primary">
            <MailCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground" role="status">
            {params.message}
          </p>
          <div className="flex w-full flex-col gap-2">
            {user && account?.role === 'patient' ? (
              <Button asChild className="w-full">
                <Link to="/patient/profile">Back to my profile</Link>
              </Button>
            ) : (
              <Button asChild className="w-full">
                <Link to="/auth/login">Sign in to MediFlow</Link>
              </Button>
            )}
          </div>
        </div>
      </AuthShell>
    );
  }

  if (params.isEmailChangeFlow && user && account) {
    return (
      <AuthShell
        title="Email address updated"
        subtitle="Your verified email address has been synchronized with your MediFlow account."
      >
        <div className="flex flex-col items-center space-y-5 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-primary">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="text-sm text-muted-foreground">
            Current account email: <span className="font-medium text-foreground">{user.email}</span>
          </p>
          <Button asChild className="w-full">
            <Link to={account.role === 'patient' ? '/patient/profile' : '/'}>
              Return to my profile
            </Link>
          </Button>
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
