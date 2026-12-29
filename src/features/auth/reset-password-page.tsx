import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, KeyRound, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { resetPasswordSchema } from '@/features/auth/auth-schemas';
import { AuthShell } from '@/features/auth/auth-shell';
import { useAuth } from '@/features/auth/use-auth';

export function ResetPasswordPage() {
  const { session, isLoading, isConfigured, updatePassword } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [updated, setUpdated] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);

    const parsed = resetPasswordSchema.safeParse({ password, confirmPassword });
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
      const result = await updatePassword(parsed.data.password);
      if (!result.ok) {
        setFormError(result.error ?? 'Unable to update password.');
        return;
      }
      setUpdated(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Set a new password"
      subtitle="Choose a strong password of at least 10 characters including letters and numbers."
    >
      {updated ? (
        <div className="flex flex-col items-center text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-primary">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="text-sm leading-relaxed text-foreground">
            Your password has been updated successfully.
          </p>
          <Button asChild className="mt-6 w-full">
            <Link to="/auth/login">Continue to sign in</Link>
          </Button>
        </div>
      ) : isLoading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>Verifying recovery link…</span>
        </div>
      ) : !session ? (
        <div className="space-y-4 text-center">
          <p className="text-sm text-muted-foreground">
            This recovery link is missing, invalid, or has expired. Request a new password reset
            email to continue.
          </p>
          <Button asChild variant="outline" className="w-full">
            <Link to="/auth/forgot-password">Request new link</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
          {formError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-[#f3c6c2] bg-[#fef1f0] p-3 text-sm text-[#9b1c1c]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="reset-password">New password</Label>
            <Input
              id="reset-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting || !isConfigured}
              required
            />
            {fieldErrors['password'] ? (
              <p className="text-xs font-medium text-[#b42318]">{fieldErrors['password']}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reset-confirm">Confirm new password</Label>
            <Input
              id="reset-confirm"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={submitting || !isConfigured}
              required
            />
            {fieldErrors['confirmPassword'] ? (
              <p className="text-xs font-medium text-[#b42318]">{fieldErrors['confirmPassword']}</p>
            ) : null}
          </div>

          <Button type="submit" size="lg" className="w-full" disabled={submitting || !isConfigured}>
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            )}
            {submitting ? 'Updating…' : 'Update password'}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
