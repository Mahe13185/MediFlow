import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  Lock,
  ShieldCheck,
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
import {
  doctorCredentialRequestSchema,
  doctorProfileUpdateSchema,
  fetchMyDoctorProfile,
  listDoctorCredentialChanges,
  submitDoctorCredentialChange,
  updateMyDoctorProfile,
  type DoctorCredentialChangeRequest,
  type DoctorProfileData,
} from '@/features/doctors/doctor-management-api';
import { formatReviewTimestamp } from '@/features/identity-review/identity-review-api';

const DURATION_OPTIONS = [15, 30, 60] as const;

function requestBadge(status: DoctorCredentialChangeRequest['status']) {
  if (status === 'pending') {
    return (
      <Badge variant="warning">
        <Clock className="h-3 w-3" aria-hidden="true" />
        Pending review
      </Badge>
    );
  }
  if (status === 'approved') {
    return (
      <Badge variant="mint">
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
        Approved
      </Badge>
    );
  }
  return <Badge variant="destructive">Rejected</Badge>;
}

export function DoctorProfilePage() {
  const [profile, setProfile] = useState<DoctorProfileData | null>(null);
  const [requests, setRequests] = useState<DoctorCredentialChangeRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [phone, setPhone] = useState('');
  const [bio, setBio] = useState('');
  const [expYears, setExpYears] = useState('0');
  const [durations, setDurations] = useState<number[]>([15, 30]);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [propLicense, setPropLicense] = useState('');
  const [propQualifications, setPropQualifications] = useState('');
  const [propSpecialty, setPropSpecialty] = useState('');
  const [reason, setReason] = useState('');
  const [reqError, setReqError] = useState<string | null>(null);
  const [reqSuccess, setReqSuccess] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submittingReq, setSubmittingReq] = useState(false);

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    const [pRes, rRes] = await Promise.all([fetchMyDoctorProfile(), listDoctorCredentialChanges()]);
    if (!pRes.ok || !pRes.data) {
      setLoadError(pRes.error ?? 'Unable to load doctor profile.');
    } else {
      setProfile(pRes.data);
      setPhone(pRes.data.phone ?? '');
      setBio(pRes.data.bio ?? '');
      setExpYears(String(pRes.data.experience_years));
      setDurations(pRes.data.offered_durations_minutes);
    }
    if (rRes.ok && rRes.data) {
      setRequests(rRes.data);
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const toggleDuration = (mins: number) => {
    setDurations((prev) =>
      prev.includes(mins) ? prev.filter((d) => d !== mins) : [...prev, mins].sort((a, b) => a - b),
    );
  };

  const handleSaveProfile = async (event: FormEvent) => {
    event.preventDefault();
    setProfileError(null);
    setProfileSuccess(null);

    const parsed = doctorProfileUpdateSchema.safeParse({
      phone,
      bio,
      experienceYears: expYears.trim() === '' ? Number.NaN : Number(expYears),
      offeredDurations: durations,
    });
    if (!parsed.success) {
      setProfileError(parsed.error.issues[0]?.message ?? 'Please review your profile details.');
      return;
    }

    setSavingProfile(true);
    try {
      const res = await updateMyDoctorProfile({
        phone: parsed.data.phone,
        bio: parsed.data.bio,
        experienceYears: parsed.data.experienceYears,
        offeredDurations: parsed.data.offeredDurations,
      });
      if (!res.ok || !res.data) {
        setProfileError(res.error ?? 'Unable to save profile.');
        return;
      }
      setProfile(res.data);
      setProfileSuccess('Your profile details and appointment durations have been updated.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePrepareChangeRequest = (event: FormEvent) => {
    event.preventDefault();
    setReqError(null);
    setReqSuccess(null);

    const parsed = doctorCredentialRequestSchema.safeParse({
      proposedLicenseNumber: propLicense,
      proposedQualifications: propQualifications,
      proposedSpecialty: propSpecialty,
      reason,
    });
    if (!parsed.success) {
      setReqError(parsed.error.issues[0]?.message ?? 'Check your proposed credential values.');
      return;
    }
    if (
      !parsed.data.proposedLicenseNumber &&
      !parsed.data.proposedQualifications &&
      !parsed.data.proposedSpecialty
    ) {
      setReqError(
        'Enter at least one proposed change (registration number, qualifications, or specialization).',
      );
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmChangeRequest = async () => {
    setSubmittingReq(true);
    setReqError(null);
    try {
      const res = await submitDoctorCredentialChange({
        proposedLicenseNumber: propLicense.trim() || undefined,
        proposedQualifications: propQualifications.trim() || undefined,
        proposedSpecialty: propSpecialty.trim() || undefined,
        reason,
      });
      if (!res.ok) {
        setReqError(res.error ?? 'Unable to submit request.');
        setConfirmOpen(false);
        return;
      }
      setPropLicense('');
      setPropQualifications('');
      setPropSpecialty('');
      setReason('');
      setConfirmOpen(false);
      setReqSuccess(
        'Credential change request submitted. Existing verified credentials stay unchanged until Admin approval.',
      );
      await loadAll();
    } finally {
      setSubmittingReq(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6" aria-busy="true">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    );
  }

  if (loadError || !profile) {
    return (
      <div className="space-y-6">
        <PageHeader badge={<Badge variant="mint">Doctor Profile</Badge>} title="Profile" />
        <Card className="border-[#f3c6c2] bg-[#fef1f0]/60">
          <CardContent className="p-5 text-sm text-[#9b1c1c]" role="alert">
            {loadError ?? 'Unable to load profile.'}
          </CardContent>
        </Card>
      </div>
    );
  }

  const hasPending = requests.some((r) => r.status === 'pending');

  return (
    <div className="space-y-8">
      <PageHeader
        badge={<Badge variant="mint">Doctor Profile</Badge>}
        title="Profile & Credentials"
        description="Update contact details, bio, experience, and offered appointment durations directly. Registration, qualifications, and specialization require Admin approval."
        actions={
          <Button asChild variant="outline">
            <Link to="/doctor">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to workspace
            </Link>
          </Button>
        }
      />

      {/* Verified Credentials (Read-only) */}
      <Card className="border-[#c5e6dc]">
        <CardHeader className="bg-secondary/45">
          <div className="flex items-center gap-2 text-primary">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            <CardTitle className="text-lg">Verified Credentials (Read-only)</CardTitle>
          </div>
          <CardDescription>
            Registration numbers remain hidden from public doctor profiles until hospital disclosure
            policy is approved.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 p-6 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Doctor Code
            </p>
            <p className="font-mono text-sm font-bold text-primary">{profile.doctor_code}</p>
          </div>
          <div>
            <p className="flex items-center gap-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <Lock className="h-3 w-3" aria-hidden="true" />
              Registration #
            </p>
            <p className="font-mono text-sm font-semibold">{profile.license_number}</p>
          </div>
          <div>
            <p className="flex items-center gap-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <Lock className="h-3 w-3" aria-hidden="true" />
              Qualifications
            </p>
            <p className="text-sm font-semibold">{profile.qualifications}</p>
          </div>
          <div>
            <p className="flex items-center gap-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <Lock className="h-3 w-3" aria-hidden="true" />
              Specialization
            </p>
            <p className="text-sm font-semibold">{profile.specialty}</p>
          </div>
        </CardContent>
      </Card>

      {/* Editable Profile */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Editable Profile & Appointment Durations</CardTitle>
          <CardDescription>
            Changes take effect immediately and are recorded in the audit log.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSaveProfile(e)} noValidate className="space-y-5">
            {profileError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-[#f3c6c2] bg-[#fef1f0] px-4 py-3 text-sm text-[#9b1c1c]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{profileError}</span>
              </div>
            ) : null}
            {profileSuccess ? (
              <div
                role="status"
                className="flex items-start gap-2 rounded-lg border border-[#c5e6dc] bg-secondary px-4 py-3 text-sm text-primary"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{profileSuccess}</span>
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="docPhone">Contact phone *</Label>
                <Input
                  id="docPhone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="docExp">Years of experience *</Label>
                <Input
                  id="docExp"
                  type="number"
                  min={0}
                  max={70}
                  value={expYears}
                  onChange={(e) => setExpYears(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="docBio">Professional bio</Label>
              <textarea
                id="docBio"
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="flex w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-foreground">
                Offered appointment durations *
              </legend>
              <div className="flex flex-wrap gap-2">
                {DURATION_OPTIONS.map((mins) => {
                  const selected = durations.includes(mins);
                  return (
                    <Button
                      key={mins}
                      type="button"
                      variant={selected ? 'default' : 'outline'}
                      size="sm"
                      aria-pressed={selected}
                      onClick={() => toggleDuration(mins)}
                    >
                      {mins} minutes
                    </Button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                Default appointment buffer: {profile.buffer_minutes} minutes (enforced at database
                level).
              </p>
            </fieldset>

            <div className="flex items-start gap-2 rounded-lg border border-border bg-secondary/30 p-3 text-xs text-muted-foreground">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span>
                Profile photo uploads are deferred until the secure private signed-URL upload
                pipeline is delivered in Phase 11.
              </span>
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={savingProfile}>
                {savingProfile ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Saving…
                  </>
                ) : (
                  'Save profile details'
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Sensitive Credential Change Request */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Request Credential Change (Admin Approval)</CardTitle>
          <CardDescription>
            Submit proposed updates to your registration number, qualifications, or specialization.
            Approved values apply only after Admin review.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {reqError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[#f3c6c2] bg-[#fef1f0] px-4 py-3 text-sm text-[#9b1c1c]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{reqError}</span>
            </div>
          ) : null}
          {reqSuccess ? (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg border border-[#c5e6dc] bg-secondary px-4 py-3 text-sm text-primary"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{reqSuccess}</span>
            </div>
          ) : null}

          <form
            onSubmit={handlePrepareChangeRequest}
            noValidate
            className="space-y-4 rounded-xl border border-border bg-background/60 p-5"
          >
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="propLicense">New registration #</Label>
                <Input
                  id="propLicense"
                  disabled={hasPending}
                  placeholder={profile.license_number}
                  value={propLicense}
                  onChange={(e) => setPropLicense(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="propQual">New qualifications</Label>
                <Input
                  id="propQual"
                  disabled={hasPending}
                  placeholder={profile.qualifications}
                  value={propQualifications}
                  onChange={(e) => setPropQualifications(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="propSpec">New specialization</Label>
                <Input
                  id="propSpec"
                  disabled={hasPending}
                  placeholder={profile.specialty}
                  value={propSpecialty}
                  onChange={(e) => setPropSpecialty(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="credReason">Reason for change *</Label>
              <textarea
                id="credReason"
                rows={2}
                disabled={hasPending}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="flex w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                {hasPending
                  ? 'You already have a pending credential change request awaiting Admin review.'
                  : 'Existing verified credentials remain active until approved.'}
              </p>
              <Button type="submit" disabled={hasPending}>
                Submit credential request
              </Button>
            </div>
          </form>

          {requests.length > 0 ? (
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {requests.map((r) => (
                <li key={r.id} className="space-y-1 p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-primary">
                      Submitted {formatReviewTimestamp(r.created_at)}
                    </span>
                    {requestBadge(r.status)}
                  </div>
                  <div className="space-y-0.5 text-xs text-muted-foreground">
                    {r.proposed_license_number ? (
                      <p>
                        Registration #: {r.current_license_number} →{' '}
                        <span className="font-mono font-semibold text-primary">
                          {r.proposed_license_number}
                        </span>
                      </p>
                    ) : null}
                    {r.proposed_qualifications ? (
                      <p>
                        Qualifications: {r.current_qualifications} →{' '}
                        <span className="font-semibold text-primary">
                          {r.proposed_qualifications}
                        </span>
                      </p>
                    ) : null}
                    {r.proposed_specialty ? (
                      <p>
                        Specialization: {r.current_specialty} →{' '}
                        <span className="font-semibold text-primary">{r.proposed_specialty}</span>
                      </p>
                    ) : null}
                    {r.review_notes ? (
                      <p className="text-foreground">Note: {r.review_notes}</p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Submit credential change request?</DialogTitle>
            <DialogDescription>
              Proposed credential updates will be sent to hospital administration for review. Your
              current verified profile remains unchanged until approved.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={submittingReq}
              onClick={() => setConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={submittingReq}
              onClick={() => void handleConfirmChangeRequest()}
            >
              {submittingReq ? 'Submitting…' : 'Confirm & submit'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
