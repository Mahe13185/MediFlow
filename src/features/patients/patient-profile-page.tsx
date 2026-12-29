import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  FileEdit,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/use-auth';
import {
  fetchMyIdentityChangeRequests,
  fetchMyPatientProfile,
  submitIdentityChangeRequest,
  updateMyPatientProfile,
} from '@/features/patients/patient-api';
import {
  emailChangeSchema,
  identityChangeRequestSchema,
  updatePatientProfileSchema,
  type IdentityChangeRequestValues,
} from '@/features/patients/patient-schemas';
import {
  formatDateOfBirth,
  formatIdentityFieldLabel,
  type IdentityChangeField,
  type IdentityChangeRequest,
  type IdentityChangeStatus,
  type PatientProfile,
} from '@/features/patients/patient-types';

const GENDER_OPTIONS = ['Female', 'Male', 'Non-binary', 'Prefer not to say'] as const;
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

interface ContactDraft {
  mobileNumber: string;
  gender: string;
  bloodGroup: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  postalCode: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
}

const EMPTY_CONTACT: ContactDraft = {
  mobileNumber: '',
  gender: '',
  bloodGroup: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  state: '',
  postalCode: '',
  emergencyContactName: '',
  emergencyContactPhone: '',
};

function toContactDraft(profile: PatientProfile): ContactDraft {
  return {
    mobileNumber: profile.mobile_number,
    gender: profile.gender ?? '',
    bloodGroup: profile.blood_group ?? '',
    addressLine1: profile.address_line1 ?? '',
    addressLine2: profile.address_line2 ?? '',
    city: profile.city ?? '',
    state: profile.state ?? '',
    postalCode: profile.postal_code ?? '',
    emergencyContactName: profile.emergency_contact_name ?? '',
    emergencyContactPhone: profile.emergency_contact_phone ?? '',
  };
}

function extractZodErrors(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>) {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? '');
    if (key && !errors[key]) {
      errors[key] = issue.message;
    }
  }
  return errors;
}

function requestStatusBadge(status: IdentityChangeStatus) {
  switch (status) {
    case 'pending':
      return (
        <Badge variant="warning">
          <Clock className="h-3 w-3" aria-hidden="true" />
          Pending review
        </Badge>
      );
    case 'approved':
      return (
        <Badge variant="mint">
          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          Approved
        </Badge>
      );
    case 'rejected':
      return (
        <Badge variant="destructive">
          <AlertCircle className="h-3 w-3" aria-hidden="true" />
          Rejected
        </Badge>
      );
  }
}

export function PatientProfilePage() {
  const { requestEmailChange, refreshAccount } = useAuth();
  const [profile, setProfile] = useState<PatientProfile | null>(null);
  const [requests, setRequests] = useState<IdentityChangeRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Contact form state
  const [contactDraft, setContactDraft] = useState<ContactDraft>(EMPTY_CONTACT);
  const [contactErrors, setContactErrors] = useState<Record<string, string>>({});
  const [isSavingContact, setIsSavingContact] = useState(false);
  const [contactFeedback, setContactFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Email change state
  const [newEmail, setNewEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailFeedback, setEmailFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [pendingEmailConfirm, setPendingEmailConfirm] = useState<string | null>(null);
  const [isSubmittingEmail, setIsSubmittingEmail] = useState(false);

  // Legal identity change request state
  const [selectedField, setSelectedField] = useState<IdentityChangeField>('full_legal_name');
  const [requestedValue, setRequestedValue] = useState('');
  const [reason, setReason] = useState('');
  const [supportingInfo, setSupportingInfo] = useState('');
  const [identityErrors, setIdentityErrors] = useState<Record<string, string>>({});
  const [identityFeedback, setIdentityFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [pendingIdentityConfirm, setPendingIdentityConfirm] =
    useState<IdentityChangeRequestValues | null>(null);
  const [isSubmittingIdentity, setIsSubmittingIdentity] = useState(false);

  const isContactDirty = useMemo(() => {
    if (!profile) return false;
    const base = toContactDraft(profile);
    return (Object.keys(base) as Array<keyof ContactDraft>).some(
      (key) => contactDraft[key] !== base[key],
    );
  }, [profile, contactDraft]);

  const setContactField = useCallback((key: keyof ContactDraft, value: string) => {
    setContactDraft((prev) => ({ ...prev, [key]: value }));
  }, []);

  useEffect(() => {
    let active = true;

    const load = async () => {
      setIsLoading(true);
      setLoadError(null);
      const [profileRes, reqRes] = await Promise.all([
        fetchMyPatientProfile(),
        fetchMyIdentityChangeRequests(),
      ]);

      if (!active) return;

      if (!profileRes.ok) {
        setLoadError(profileRes.error ?? 'Unable to load your profile.');
      } else if (profileRes.data) {
        setProfile(profileRes.data);
        setContactDraft(toContactDraft(profileRes.data));
      }

      if (reqRes.ok && reqRes.data) {
        setRequests(reqRes.data);
      }

      setIsLoading(false);
    };

    void load();
    return () => {
      active = false;
    };
  }, []);

  const handleSaveContact = async (event: FormEvent) => {
    event.preventDefault();
    setContactErrors({});
    setContactFeedback(null);

    const parsed = updatePatientProfileSchema.safeParse(contactDraft);
    if (!parsed.success) {
      setContactErrors(extractZodErrors(parsed.error.issues));
      return;
    }

    setIsSavingContact(true);
    try {
      const result = await updateMyPatientProfile(parsed.data);
      if (!result.ok || !result.data) {
        setContactFeedback({
          type: 'error',
          message: result.error ?? 'Could not save your contact details.',
        });
        return;
      }

      setProfile(result.data);
      setContactDraft(toContactDraft(result.data));
      await refreshAccount();
      setContactFeedback({
        type: 'success',
        message: 'Your contact and profile details have been updated.',
      });
    } finally {
      setIsSavingContact(false);
    }
  };

  const handlePrepareEmailChange = (event: FormEvent) => {
    event.preventDefault();
    setEmailError(null);
    setEmailFeedback(null);

    const parsed = emailChangeSchema.safeParse({ newEmail });
    if (!parsed.success) {
      setEmailError(parsed.error.issues[0]?.message ?? 'Enter a valid email address.');
      return;
    }

    const normalized = parsed.data.newEmail.trim().toLowerCase();
    if (profile?.email && normalized === profile.email.toLowerCase()) {
      setEmailError('Enter an email address different from your current verified email.');
      return;
    }

    setPendingEmailConfirm(normalized);
  };

  const handleConfirmEmailChange = async () => {
    if (!pendingEmailConfirm) return;
    setIsSubmittingEmail(true);
    setEmailFeedback(null);
    try {
      const result = await requestEmailChange(pendingEmailConfirm);
      if (!result.ok) {
        setEmailFeedback({
          type: 'error',
          message: result.error ?? 'Could not start email change verification.',
        });
        return;
      }

      setNewEmail('');
      setEmailFeedback({
        type: 'success',
        message:
          'Verification link(s) sent. Confirm the email change from your inbox(es) to update your account email. Your current email remains active until verification is completed.',
      });
    } finally {
      setIsSubmittingEmail(false);
      setPendingEmailConfirm(null);
    }
  };

  const handlePrepareIdentityRequest = (event: FormEvent) => {
    event.preventDefault();
    setIdentityErrors({});
    setIdentityFeedback(null);
    if (!profile) return;

    const parsed = identityChangeRequestSchema.safeParse({
      fieldName: selectedField,
      requestedValue,
      reason,
      supportingInfo,
    });
    if (!parsed.success) {
      setIdentityErrors(extractZodErrors(parsed.error.issues));
      return;
    }

    const currentValue =
      parsed.data.fieldName === 'full_legal_name' ? profile.full_legal_name : profile.date_of_birth;
    if (parsed.data.requestedValue.trim() === currentValue.trim()) {
      setIdentityErrors({
        requestedValue: 'Requested value must differ from your current verified value.',
      });
      return;
    }

    const hasPendingForField = requests.some(
      (r) => r.field_name === parsed.data.fieldName && r.status === 'pending',
    );
    if (hasPendingForField) {
      setIdentityFeedback({
        type: 'error',
        message: `You already have a pending request to update your ${formatIdentityFieldLabel(parsed.data.fieldName).toLowerCase()}. Please wait for hospital review.`,
      });
      return;
    }

    setPendingIdentityConfirm(parsed.data);
  };

  const handleConfirmIdentityRequest = async () => {
    if (!pendingIdentityConfirm) return;
    setIsSubmittingIdentity(true);
    setIdentityFeedback(null);
    try {
      const result = await submitIdentityChangeRequest(pendingIdentityConfirm);
      if (!result.ok || !result.data) {
        setIdentityFeedback({
          type: 'error',
          message: result.error ?? 'Could not submit your identity change request.',
        });
        return;
      }

      const created = result.data;
      setRequests((prev) => [created, ...prev]);
      setRequestedValue('');
      setReason('');
      setSupportingInfo('');
      setIdentityFeedback({
        type: 'success',
        message:
          'Your request has been submitted and marked Pending review. Your existing verified identity will remain unchanged until hospital staff approve it.',
      });
    } finally {
      setIsSubmittingIdentity(false);
      setPendingIdentityConfirm(null);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading profile settings">
        <Skeleton className="h-20 w-full rounded-xl" />
        <Skeleton className="h-72 w-full rounded-xl" />
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
    );
  }

  if (loadError || !profile) {
    return (
      <div className="space-y-6">
        <PageHeader
          badge={<Badge variant="mint">Patient Profile</Badge>}
          title="Profile & Identity"
          actions={
            <Button asChild variant="outline">
              <Link to="/patient">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to overview
              </Link>
            </Button>
          }
        />
        <Card className="border-[#f3c6c2] bg-[#fef1f0]/60">
          <CardContent className="flex items-start gap-3 p-5 text-sm text-[#9b1c1c]" role="alert">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <p>{loadError ?? 'Patient profile could not be loaded.'}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const hasPendingForSelectedField = requests.some(
    (r) => r.field_name === selectedField && r.status === 'pending',
  );
  const currentSelectedValue =
    selectedField === 'full_legal_name' ? profile.full_legal_name : profile.date_of_birth;

  return (
    <div className="space-y-8">
      <PageHeader
        badge={<Badge variant="mint">Patient Profile</Badge>}
        title="Profile & Identity Management"
        description="Update your contact details independently. Verified identity fields and email changes require confirmation."
        actions={
          <Button asChild variant="outline">
            <Link to="/patient">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to dashboard
            </Link>
          </Button>
        }
      />

      {/* Section 1: Read-only Verified Identity */}
      <Card className="border-[#DFE3F0]">
        <CardHeader className="bg-secondary/45">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-primary">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              <CardTitle className="text-lg">Verified Identity (Read-only)</CardTitle>
            </div>
            {profile.is_active && profile.account_is_active ? (
              <Badge variant="accent">Active</Badge>
            ) : (
              <Badge variant="destructive">Deactivated</Badge>
            )}
          </div>
          <CardDescription>
            These fields uniquely identify your hospital record and cannot be edited directly.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6 p-6 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Patient ID
            </p>
            <p className="font-mono text-lg font-bold text-primary">{profile.patient_code}</p>
          </div>
          <div className="space-y-1">
            <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <Lock className="h-3 w-3" aria-hidden="true" />
              Full legal name
            </p>
            <p className="text-sm font-semibold text-foreground">{profile.full_legal_name}</p>
          </div>
          <div className="space-y-1">
            <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <Lock className="h-3 w-3" aria-hidden="true" />
              Date of birth
            </p>
            <p className="text-sm font-semibold text-foreground">
              {formatDateOfBirth(profile.date_of_birth)}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Section 2: Editable Contact & Profile Details */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-primary">
            <FileEdit className="h-5 w-5" aria-hidden="true" />
            <CardTitle className="text-lg">Contact & Profile Details</CardTitle>
          </div>
          <CardDescription>
            Changes here take effect immediately and are recorded in the hospital audit log.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSaveContact(e)} noValidate className="space-y-6">
            {contactFeedback ? (
              <div
                role={contactFeedback.type === 'error' ? 'alert' : 'status'}
                className={
                  contactFeedback.type === 'error'
                    ? 'flex items-start gap-2.5 rounded-lg border border-[#f3c6c2] bg-[#fef1f0] px-4 py-3 text-sm text-[#9b1c1c]'
                    : 'flex items-start gap-2.5 rounded-lg border border-[#DFE3F0] bg-secondary px-4 py-3 text-sm text-primary'
                }
              >
                {contactFeedback.type === 'error' ? (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{contactFeedback.message}</span>
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="mobileNumber">Mobile number *</Label>
                <Input
                  id="mobileNumber"
                  type="tel"
                  autoComplete="tel"
                  value={contactDraft.mobileNumber}
                  onChange={(e) => setContactField('mobileNumber', e.target.value)}
                  aria-invalid={Boolean(contactErrors['mobileNumber'])}
                />
                {contactErrors['mobileNumber'] ? (
                  <p className="text-xs text-[#9b1c1c]">{contactErrors['mobileNumber']}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="gender">Gender</Label>
                <select
                  id="gender"
                  value={contactDraft.gender}
                  onChange={(e) => setContactField('gender', e.target.value)}
                  className="flex h-10 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">Prefer not to specify</option>
                  {GENDER_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bloodGroup">Blood group</Label>
                <select
                  id="bloodGroup"
                  value={contactDraft.bloodGroup}
                  onChange={(e) => setContactField('bloodGroup', e.target.value)}
                  className="flex h-10 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">Not specified</option>
                  {BLOOD_GROUPS.map((bg) => (
                    <option key={bg} value={bg}>
                      {bg}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-4 border-t border-border/70 pt-5">
              <h3 className="text-sm font-semibold text-primary">Address</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="addressLine1">Address line 1</Label>
                  <Input
                    id="addressLine1"
                    autoComplete="address-line1"
                    value={contactDraft.addressLine1}
                    onChange={(e) => setContactField('addressLine1', e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="addressLine2">Address line 2</Label>
                  <Input
                    id="addressLine2"
                    autoComplete="address-line2"
                    value={contactDraft.addressLine2}
                    onChange={(e) => setContactField('addressLine2', e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="city">City</Label>
                  <Input
                    id="city"
                    autoComplete="address-level2"
                    value={contactDraft.city}
                    onChange={(e) => setContactField('city', e.target.value)}
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="state">State</Label>
                    <Input
                      id="state"
                      autoComplete="address-level1"
                      value={contactDraft.state}
                      onChange={(e) => setContactField('state', e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="postalCode">Postal code</Label>
                    <Input
                      id="postalCode"
                      autoComplete="postal-code"
                      value={contactDraft.postalCode}
                      onChange={(e) => setContactField('postalCode', e.target.value)}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-4 border-t border-border/70 pt-5">
              <h3 className="text-sm font-semibold text-primary">Emergency Contact</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="emergencyContactName">Contact name</Label>
                  <Input
                    id="emergencyContactName"
                    value={contactDraft.emergencyContactName}
                    onChange={(e) => setContactField('emergencyContactName', e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="emergencyContactPhone">Contact phone</Label>
                  <Input
                    id="emergencyContactPhone"
                    type="tel"
                    value={contactDraft.emergencyContactPhone}
                    onChange={(e) => setContactField('emergencyContactPhone', e.target.value)}
                    aria-invalid={Boolean(contactErrors['emergencyContactPhone'])}
                  />
                  {contactErrors['emergencyContactPhone'] ? (
                    <p className="text-xs text-[#9b1c1c]">
                      {contactErrors['emergencyContactPhone']}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border/70 pt-5">
              <Button
                type="button"
                variant="outline"
                disabled={!isContactDirty || isSavingContact}
                onClick={() => {
                  setContactDraft(toContactDraft(profile));
                  setContactErrors({});
                  setContactFeedback(null);
                }}
              >
                Reset changes
              </Button>
              <Button type="submit" disabled={!isContactDirty || isSavingContact}>
                {isSavingContact ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Saving…
                  </>
                ) : (
                  'Save contact details'
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Section 3: Verified Email Change */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-primary">
            <Mail className="h-5 w-5" aria-hidden="true" />
            <CardTitle className="text-lg">Email Address Change</CardTitle>
          </div>
          <CardDescription>
            Email changes require verification via confirmation links sent through Supabase Auth.
            Your current verified email stays active until confirmation finishes.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-background/80 px-4 py-3 text-sm">
            <span className="text-muted-foreground">Current verified email:</span>
            <span className="font-semibold text-foreground">{profile.email ?? 'Not set'}</span>
            {profile.email_verified ? <Badge variant="mint">Verified</Badge> : null}
          </div>

          {emailFeedback ? (
            <div
              role={emailFeedback.type === 'error' ? 'alert' : 'status'}
              className={
                emailFeedback.type === 'error'
                  ? 'flex items-start gap-2.5 rounded-lg border border-[#f3c6c2] bg-[#fef1f0] px-4 py-3 text-sm text-[#9b1c1c]'
                  : 'flex items-start gap-2.5 rounded-lg border border-[#DFE3F0] bg-secondary px-4 py-3 text-sm text-primary'
              }
            >
              {emailFeedback.type === 'error' ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{emailFeedback.message}</span>
            </div>
          ) : null}

          <form
            onSubmit={handlePrepareEmailChange}
            noValidate
            className="flex flex-col gap-3 sm:flex-row sm:items-start"
          >
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="newEmail">New email address</Label>
              <Input
                id="newEmail"
                type="email"
                autoComplete="email"
                placeholder="name@example.com"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                aria-invalid={Boolean(emailError)}
              />
              {emailError ? <p className="text-xs text-[#9b1c1c]">{emailError}</p> : null}
            </div>
            <Button type="submit" variant="outline" className="sm:mt-6">
              Request email change
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Section 4: Legal Identity Change Requests */}
      <Card id="identity-requests">
        <CardHeader>
          <div className="flex items-center gap-2 text-primary">
            <Lock className="h-5 w-5" aria-hidden="true" />
            <CardTitle className="text-lg">Legal Identity Change Requests</CardTitle>
          </div>
          <CardDescription>
            To protect medical record integrity, changes to your full legal name or date of birth
            must be reviewed and approved by authorized hospital staff.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {identityFeedback ? (
            <div
              role={identityFeedback.type === 'error' ? 'alert' : 'status'}
              className={
                identityFeedback.type === 'error'
                  ? 'flex items-start gap-2.5 rounded-lg border border-[#f3c6c2] bg-[#fef1f0] px-4 py-3 text-sm text-[#9b1c1c]'
                  : 'flex items-start gap-2.5 rounded-lg border border-[#DFE3F0] bg-secondary px-4 py-3 text-sm text-primary'
              }
            >
              {identityFeedback.type === 'error' ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{identityFeedback.message}</span>
            </div>
          ) : null}

          <form
            onSubmit={handlePrepareIdentityRequest}
            noValidate
            className="space-y-4 rounded-xl border border-border bg-background/60 p-5"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="identityField">Field to update</Label>
                <select
                  id="identityField"
                  value={selectedField}
                  onChange={(e) => {
                    setSelectedField(e.target.value as IdentityChangeField);
                    setRequestedValue('');
                    setIdentityErrors({});
                  }}
                  className="flex h-10 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="full_legal_name">Full legal name</option>
                  <option value="date_of_birth">Date of birth</option>
                </select>
                <p className="text-xs text-muted-foreground">
                  Current verified value:{' '}
                  <span className="font-medium text-foreground">
                    {selectedField === 'date_of_birth'
                      ? formatDateOfBirth(currentSelectedValue)
                      : currentSelectedValue}
                  </span>
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="requestedValue">
                  {selectedField === 'date_of_birth'
                    ? 'Requested date of birth'
                    : 'Requested full legal name'}
                </Label>
                <Input
                  id="requestedValue"
                  type={selectedField === 'date_of_birth' ? 'date' : 'text'}
                  disabled={hasPendingForSelectedField}
                  value={requestedValue}
                  onChange={(e) => setRequestedValue(e.target.value)}
                  aria-invalid={Boolean(identityErrors['requestedValue'])}
                />
                {identityErrors['requestedValue'] ? (
                  <p className="text-xs text-[#9b1c1c]">{identityErrors['requestedValue']}</p>
                ) : null}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="changeReason">Reason for change *</Label>
              <textarea
                id="changeReason"
                rows={3}
                disabled={hasPendingForSelectedField}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Explain why this verified identity field needs correction (e.g., spelling correction or legal name change)."
                className="flex w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
                aria-invalid={Boolean(identityErrors['reason'])}
              />
              {identityErrors['reason'] ? (
                <p className="text-xs text-[#9b1c1c]">{identityErrors['reason']}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="supportingInfo">Supporting information (optional)</Label>
              <Input
                id="supportingInfo"
                disabled={hasPendingForSelectedField}
                value={supportingInfo}
                onChange={(e) => setSupportingInfo(e.target.value)}
                placeholder="Optional reference details (do not enter Aadhaar or PAN numbers)"
              />
              {identityErrors['supportingInfo'] ? (
                <p className="text-xs text-[#9b1c1c]">{identityErrors['supportingInfo']}</p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-muted-foreground">
                {hasPendingForSelectedField
                  ? `A pending request for ${formatIdentityFieldLabel(selectedField).toLowerCase()} is already awaiting review.`
                  : 'Submitting creates a pending request; your record stays unchanged until approved.'}
              </p>
              <Button type="submit" disabled={hasPendingForSelectedField}>
                Submit change request
              </Button>
            </div>
          </form>

          {/* Request history */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-primary">Request History</h3>
            {requests.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">
                No legal identity change requests have been submitted.
              </p>
            ) : (
              <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                {requests.map((req) => (
                  <li key={req.id} className="space-y-2 p-4 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        {formatIdentityFieldLabel(req.field_name)}
                      </span>
                      {requestStatusBadge(req.status)}
                    </div>
                    <p className="text-muted-foreground">
                      <span className="font-medium text-foreground">
                        {req.field_name === 'date_of_birth'
                          ? formatDateOfBirth(req.current_value)
                          : req.current_value}
                      </span>{' '}
                      →{' '}
                      <span className="font-medium text-primary">
                        {req.field_name === 'date_of_birth'
                          ? formatDateOfBirth(req.requested_value)
                          : req.requested_value}
                      </span>
                    </p>
                    <p className="text-xs text-muted-foreground">Reason: {req.reason}</p>
                    {req.supporting_info ? (
                      <p className="text-xs text-muted-foreground">
                        Supporting info: {req.supporting_info}
                      </p>
                    ) : null}
                    {req.review_notes ? (
                      <p className="text-xs text-primary">Review note: {req.review_notes}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Section 5: Preserved Family/Dependent Architecture Note */}
      <Card className="border-border/80 bg-secondary/25">
        <CardContent className="flex items-start gap-3 p-5 text-sm text-muted-foreground">
          <Users className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold text-primary">Independent record isolation</p>
            <p>
              This profile strictly displays your own patient record ({profile.patient_code}).
              Family and dependent account management will be added in a future milestone with
              separate patient IDs and explicit authorization controls.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Confirmation Dialog — Email Change */}
      <Dialog
        open={Boolean(pendingEmailConfirm)}
        onOpenChange={(open) => !open && setPendingEmailConfirm(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm email address change</DialogTitle>
            <DialogDescription>
              We will send verification link(s) to confirm changing your account email to{' '}
              <span className="font-semibold text-foreground">{pendingEmailConfirm}</span>. Your
              current email stays active until verification is completed.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmittingEmail}
              onClick={() => setPendingEmailConfirm(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isSubmittingEmail}
              onClick={() => void handleConfirmEmailChange()}
            >
              {isSubmittingEmail ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Sending…
                </>
              ) : (
                'Send verification link'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmation Dialog — Legal Identity Change Request */}
      <Dialog
        open={Boolean(pendingIdentityConfirm)}
        onOpenChange={(open) => !open && setPendingIdentityConfirm(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Submit identity change request?</DialogTitle>
            <DialogDescription>
              {pendingIdentityConfirm ? (
                <>
                  You are requesting to change your{' '}
                  <span className="font-semibold text-foreground">
                    {formatIdentityFieldLabel(pendingIdentityConfirm.fieldName).toLowerCase()}
                  </span>{' '}
                  to{' '}
                  <span className="font-semibold text-primary">
                    {pendingIdentityConfirm.fieldName === 'date_of_birth'
                      ? formatDateOfBirth(pendingIdentityConfirm.requestedValue)
                      : pendingIdentityConfirm.requestedValue}
                  </span>
                  . Your existing verified record will not change until approved by authorized
                  hospital staff.
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmittingIdentity}
              onClick={() => setPendingIdentityConfirm(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isSubmittingIdentity}
              onClick={() => void handleConfirmIdentityRequest()}
            >
              {isSubmittingIdentity ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Submitting…
                </>
              ) : (
                'Confirm & submit'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
