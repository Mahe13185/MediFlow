import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { AlertCircle, Loader2, LogIn } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { loginSchema } from '@/features/auth/auth-schemas';
import { AuthShell } from '@/features/auth/auth-shell';
import { evaluatePortalAccess } from '@/features/auth/auth-types';
import { useAuth } from '@/features/auth/use-auth';

export function LoginPage() {
  const { signIn, user, account, isLoading, isConfigured } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // If already signed in and permitted for their own portal, redirect cleanly (no loop)
  if (!isLoading && user && account) {
    const access = evaluatePortalAccess(account);
    if (access.allowed) {
      return <Navigate to={access.targetPath} replace />;
    }
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '');
        if (key && !nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    try {
      const result = await signIn(parsed.data.email, parsed.data.password);
      if (!result.ok) {
        setFormError(result.error ?? 'Unable to sign in.');
        return;
      }

      const access = evaluatePortalAccess(result.account ?? null);
      if (!access.allowed) {
        setFormError(access.message);
        return;
      }

      void navigate(access.targetPath, { replace: true });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in with your registered MediFlow email to access your portal."
      footer={
        <p>
          New patient?{' '}
          <Link to="/auth/register" className="font-semibold text-primary hover:underline">
            Create a patient account
          </Link>
        </p>
      }
    >
      {!isConfigured ? (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-lg border border-[#f7d9b5] bg-[#fef4e6] p-3 text-sm text-[#8a3a06]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in
            .env.local.
          </span>
        </div>
      ) : null}

      {formError ? (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-lg border border-[#f3c6c2] bg-[#fef1f0] p-3 text-sm text-[#9b1c1c]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      ) : null}

      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="login-email">Email address</Label>
          <Input
            id="login-email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={Boolean(fieldErrors['email'])}
            disabled={submitting || !isConfigured}
            required
          />
          {fieldErrors['email'] ? (
            <p className="text-xs font-medium text-[#b42318]">{fieldErrors['email']}</p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="login-password">Password</Label>
            <Link
              to="/auth/forgot-password"
              className="text-xs font-medium text-primary hover:underline"
            >
              Forgot password?
            </Link>
          </div>
          <Input
            id="login-password"
            type="password"
            autoComplete="current-password"
            placeholder="Enter your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={Boolean(fieldErrors['password'])}
            disabled={submitting || !isConfigured}
            required
          />
          {fieldErrors['password'] ? (
            <p className="text-xs font-medium text-[#b42318]">{fieldErrors['password']}</p>
          ) : null}
        </div>

        <Button
          type="submit"
          className="mt-2 w-full"
          size="lg"
          disabled={submitting || !isConfigured}
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <LogIn className="h-4 w-4" aria-hidden="true" />
          )}
          {submitting ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>

      <p className="mt-6 border-t border-border pt-4 text-center text-xs leading-relaxed text-muted-foreground">
        Doctor, Help Desk, and Administrator accounts are provisioned by hospital administration and
        cannot be self-registered here.
      </p>
    </AuthShell>
  );
}
