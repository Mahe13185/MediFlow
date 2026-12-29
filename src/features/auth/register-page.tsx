import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Loader2, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { patientRegistrationSchema } from '@/features/auth/auth-schemas';
import { AuthShell } from '@/features/auth/auth-shell';
import { getPortalPathForRole } from '@/features/auth/auth-types';
import { useAuth } from '@/features/auth/use-auth';

export function RegisterPage() {
  const { registerPatient, isConfigured } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    fullLegalName: '',
    dateOfBirth: '',
    email: '',
    mobileNumber: '',
    password: '',
    confirmPassword: '',
    gender: '',
    bloodGroup: '',
    addressLine1: '',
    addressLine2: '',
    city: '',
    state: '',
    postalCode: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [verificationSent, setVerificationSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const update = (key: keyof typeof form, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);

    const parsed = patientRegistrationSchema.safeParse(form);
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
      const result = await registerPatient(parsed.data);
      if (!result.ok) {
        setFormError(result.error ?? 'Unable to create your account.');
        return;
      }

      if (result.needsEmailVerification) {
        setVerificationSent(true);
        return;
      }

      if (result.account) {
        void navigate(getPortalPathForRole(result.account.role), { replace: true });
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (verificationSent) {
    return (
      <AuthShell
        title="Verify your email"
        subtitle="One quick step to activate your MediFlow patient account."
      >
        <div className="flex flex-col items-center text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-primary">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="text-sm leading-relaxed text-foreground">
            We sent a verification link to <span className="font-semibold">{form.email}</span>. Open
            the email and click the link before signing in.
          </p>
          <p className="mt-3 text-xs text-muted-foreground">
            Your unique MediFlow patient identifier is generated securely by the database when your
            account is created.
          </p>
          <Button asChild className="mt-6 w-full" variant="outline">
            <Link to="/auth/login">Go to sign in</Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      wide
      title="Create patient account"
      subtitle="Register with your email to manage appointments and access your MediFlow profile. Family/dependent management will be added in a subsequent release."
      footer={
        <p>
          Already have an account?{' '}
          <Link to="/auth/login" className="font-semibold text-primary hover:underline">
            Sign in
          </Link>
        </p>
      }
    >
      {formError ? (
        <div
          role="alert"
          className="mb-6 flex items-start gap-2.5 rounded-lg border border-[#f3c6c2] bg-[#fef1f0] p-3 text-sm text-[#9b1c1c]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      ) : null}

      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-6">
        <div className="space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-primary">
            Required details
          </h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="reg-name">Full legal name</Label>
              <Input
                id="reg-name"
                value={form.fullLegalName}
                onChange={(e) => update('fullLegalName', e.target.value)}
                autoComplete="name"
                disabled={submitting || !isConfigured}
                required
              />
              {fieldErrors['fullLegalName'] ? (
                <p className="text-xs font-medium text-[#b42318]">{fieldErrors['fullLegalName']}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reg-dob">Date of birth</Label>
              <Input
                id="reg-dob"
                type="date"
                value={form.dateOfBirth}
                onChange={(e) => update('dateOfBirth', e.target.value)}
                disabled={submitting || !isConfigured}
                required
              />
              {fieldErrors['dateOfBirth'] ? (
                <p className="text-xs font-medium text-[#b42318]">{fieldErrors['dateOfBirth']}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reg-mobile">Mobile number</Label>
              <Input
                id="reg-mobile"
                type="tel"
                autoComplete="tel"
                placeholder="+91 98765 43210"
                value={form.mobileNumber}
                onChange={(e) => update('mobileNumber', e.target.value)}
                disabled={submitting || !isConfigured}
                required
              />
              {fieldErrors['mobileNumber'] ? (
                <p className="text-xs font-medium text-[#b42318]">{fieldErrors['mobileNumber']}</p>
              ) : null}
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="reg-email">Email address</Label>
              <Input
                id="reg-email"
                type="email"
                autoComplete="email"
                value={form.email}
                onChange={(e) => update('email', e.target.value)}
                disabled={submitting || !isConfigured}
                required
              />
              {fieldErrors['email'] ? (
                <p className="text-xs font-medium text-[#b42318]">{fieldErrors['email']}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reg-password">Password</Label>
              <Input
                id="reg-password"
                type="password"
                autoComplete="new-password"
                placeholder="Min 10 characters, letters & numbers"
                value={form.password}
                onChange={(e) => update('password', e.target.value)}
                disabled={submitting || !isConfigured}
                required
              />
              {fieldErrors['password'] ? (
                <p className="text-xs font-medium text-[#b42318]">{fieldErrors['password']}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reg-confirm">Confirm password</Label>
              <Input
                id="reg-confirm"
                type="password"
                autoComplete="new-password"
                value={form.confirmPassword}
                onChange={(e) => update('confirmPassword', e.target.value)}
                disabled={submitting || !isConfigured}
                required
              />
              {fieldErrors['confirmPassword'] ? (
                <p className="text-xs font-medium text-[#b42318]">
                  {fieldErrors['confirmPassword']}
                </p>
              ) : null}
            </div>
          </div>
        </div>

        <Separator />

        <div className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-primary">
              Optional details
            </h2>
            <span className="text-xs text-muted-foreground">
              Aadhaar and PAN are intentionally not collected.
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="reg-gender">Gender</Label>
              <Input
                id="reg-gender"
                value={form.gender}
                onChange={(e) => update('gender', e.target.value)}
                disabled={submitting || !isConfigured}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reg-blood">Blood group</Label>
              <Input
                id="reg-blood"
                placeholder="e.g., O+"
                value={form.bloodGroup}
                onChange={(e) => update('bloodGroup', e.target.value)}
                disabled={submitting || !isConfigured}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="reg-addr1">Address line 1</Label>
              <Input
                id="reg-addr1"
                autoComplete="address-line1"
                value={form.addressLine1}
                onChange={(e) => update('addressLine1', e.target.value)}
                disabled={submitting || !isConfigured}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reg-city">City</Label>
              <Input
                id="reg-city"
                autoComplete="address-level2"
                value={form.city}
                onChange={(e) => update('city', e.target.value)}
                disabled={submitting || !isConfigured}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reg-state">State</Label>
              <Input
                id="reg-state"
                autoComplete="address-level1"
                value={form.state}
                onChange={(e) => update('state', e.target.value)}
                disabled={submitting || !isConfigured}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reg-postal">Postal code</Label>
              <Input
                id="reg-postal"
                autoComplete="postal-code"
                value={form.postalCode}
                onChange={(e) => update('postalCode', e.target.value)}
                disabled={submitting || !isConfigured}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reg-ec-name">Emergency contact name</Label>
              <Input
                id="reg-ec-name"
                value={form.emergencyContactName}
                onChange={(e) => update('emergencyContactName', e.target.value)}
                disabled={submitting || !isConfigured}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="reg-ec-phone">Emergency contact phone</Label>
              <Input
                id="reg-ec-phone"
                type="tel"
                value={form.emergencyContactPhone}
                onChange={(e) => update('emergencyContactPhone', e.target.value)}
                disabled={submitting || !isConfigured}
              />
            </div>
          </div>
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={submitting || !isConfigured}>
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <UserPlus className="h-4 w-4" aria-hidden="true" />
          )}
          {submitting ? 'Creating account…' : 'Create patient account'}
        </Button>
      </form>
    </AuthShell>
  );
}
