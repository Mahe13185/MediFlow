import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  Check,
  Copy,
  Droplets,
  FileText,
  Mail,
  MapPin,
  PencilLine,
  Phone,
  RefreshCw,
  ShieldCheck,
  UserCircle,
  Users,
} from 'lucide-react';
import { FloatingBackground } from '@/components/motion/floating-background';
import { ScrollReveal } from '@/components/motion/scroll-reveal';
import { StaggerContainer } from '@/components/motion/stagger-container';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  appointmentBadgeVariant,
  formatAppointmentStatusLabel,
  formatSlotDateTime,
  listMyAppointments,
  listMyResolutionProposals,
  type PatientAppointmentRow,
  type ResolutionProposalRow,
} from '@/features/appointments/appointments-api';
import {
  fetchMyIdentityChangeRequests,
  fetchMyPatientProfile,
} from '@/features/patients/patient-api';
import {
  formatDateOfBirth,
  formatPatientAddress,
  type IdentityChangeRequest,
  type PatientProfile,
} from '@/features/patients/patient-types';

function ProfileField({
  label,
  value,
  icon,
}: {
  label: string;
  value: string | null | undefined;
  icon?: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <dt className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
        {icon}
        <span>{label}</span>
      </dt>
      <dd className="text-sm font-medium text-foreground">
        {value && value.trim().length > 0 ? (
          value
        ) : (
          <span className="font-normal text-muted-foreground">Not provided</span>
        )}
      </dd>
    </div>
  );
}

export function PatientOverviewPage() {
  const [profile, setProfile] = useState<PatientProfile | null>(null);
  const [requests, setRequests] = useState<IdentityChangeRequest[]>([]);
  const [appointments, setAppointments] = useState<PatientAppointmentRow[]>([]);
  const [proposals, setProposals] = useState<ResolutionProposalRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  const loadDashboard = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const [profileRes, reqRes, apptRes, propRes] = await Promise.all([
      fetchMyPatientProfile(),
      fetchMyIdentityChangeRequests(),
      listMyAppointments(),
      listMyResolutionProposals(),
    ]);

    if (!profileRes.ok) {
      setError(profileRes.error ?? 'Unable to load your patient profile.');
    } else {
      setProfile(profileRes.data ?? null);
    }

    if (reqRes.ok && reqRes.data) {
      setRequests(reqRes.data);
    }
    if (apptRes.ok && apptRes.data) {
      setAppointments(apptRes.data);
    }
    if (propRes.ok && propRes.data) {
      setProposals(propRes.data);
    }

    setIsLoading(false);
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleCopyPatientId = async () => {
    if (!profile?.patient_code) return;
    try {
      await navigator.clipboard.writeText(profile.patient_code);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    } catch {
      setCopiedId(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading patient dashboard">
        <div className="space-y-2 border-b border-border/80 pb-6">
          <Skeleton className="h-5 w-28" />
          <Skeleton className="h-9 w-72" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
        <Skeleton className="h-48 w-full rounded-xl" />
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-44 w-full rounded-xl" />
          <Skeleton className="h-44 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-6">
        <PageHeader
          badge={<Badge variant="mint">Patient Portal</Badge>}
          title="Patient Dashboard"
          description="View your verified identity details and manage your MediFlow profile."
        />
        <Card className="border-[#f3c6c2] bg-[#fef1f0]/60">
          <CardContent
            className="flex flex-col justify-between gap-3 p-5 text-sm text-[#9b1c1c] sm:flex-row sm:items-center"
            role="alert"
          >
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">Unable to load your profile</p>
                <p>{error}</p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0 bg-white"
              onClick={() => void loadDashboard()}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Retry
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="space-y-6">
        <PageHeader
          badge={<Badge variant="mint">Patient Portal</Badge>}
          title="Patient Dashboard"
          description="Your account does not yet have an active patient record linked."
        />
        <EmptyState
          icon={<UserCircle className="h-6 w-6" />}
          title="Patient profile not available"
          description="Please contact the hospital Help Desk if you expected to see an existing MediFlow patient record."
        />
      </div>
    );
  }

  const formattedAddress = formatPatientAddress(profile);
  const emergencySummary =
    profile.emergency_contact_name || profile.emergency_contact_phone
      ? [profile.emergency_contact_name, profile.emergency_contact_phone]
          .filter(Boolean)
          .join(' — ')
      : null;
  const pendingRequestsCount = requests.filter((r) => r.status === 'pending').length;
  const pendingProposalsCount = proposals.filter(
    (p) => p.status === 'proposal_pending_patient',
  ).length;
  const nowMs = Date.now();
  const upcomingAppointments = appointments
    .filter(
      (a) =>
        ['confirmed', 'checked_in', 'in_consultation'].includes(a.status) &&
        new Date(a.slot_end).getTime() >= nowMs,
    )
    .sort((a, b) => new Date(a.slot_start).getTime() - new Date(b.slot_start).getTime());

  return (
    <div className="space-y-8">
      {/* Animated Hero Welcome Banner + Verified Patient ID glass card */}
      <ScrollReveal direction="fade">
        <section className="mf-hero-gradient relative overflow-hidden rounded-3xl p-6 text-white shadow-[var(--shadow-card)] sm:p-8">
          <FloatingBackground variant="hero" />
          <div className="relative z-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className="border-[#58e6d0]/40 bg-white/12 text-[#e5f8f3] backdrop-blur-sm">
                  Patient Portal
                </Badge>
                {profile.is_active && profile.account_is_active ? (
                  <Badge className="border-[#58e6d0]/45 bg-[#19c6b0]/25 text-white">
                    <span className="mf-live-dot inline-block h-1.5 w-1.5 rounded-full bg-[#58e6d0]" />
                    Active Account
                  </Badge>
                ) : (
                  <Badge variant="destructive">Deactivated</Badge>
                )}
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-white sm:text-4xl">
                Welcome, {profile.full_legal_name}
              </h1>
              <p className="max-w-xl text-sm leading-relaxed text-white/85 sm:text-base">
                Your verified MediFlow patient identity, upcoming appointments, and secure medical
                records — all in one calm workspace.
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                <Button
                  asChild
                  className="bg-white from-white to-white text-[#073b3a] shadow-sm hover:bg-[#e5f8f3] hover:from-[#e5f8f3] hover:to-[#e5f8f3]"
                >
                  <Link to="/patient/appointments">
                    <CalendarClock className="h-4 w-4" aria-hidden="true" />
                    Appointments
                  </Link>
                </Button>
                <Button
                  asChild
                  variant="outline"
                  className="border-white/30 bg-white/10 text-white backdrop-blur-sm hover:border-[#58e6d0] hover:bg-white/20 hover:text-white"
                >
                  <Link to="/patient/profile">
                    <PencilLine className="h-4 w-4" aria-hidden="true" />
                    Edit Profile
                  </Link>
                </Button>
              </div>
            </div>

            <div className="mf-glass-dark shrink-0 rounded-2xl p-5 lg:min-w-[270px]">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-[#58e6d0]">
                Verified Patient ID
              </p>
              <p
                className="mt-1.5 font-mono text-2xl font-bold tracking-tight text-white sm:text-3xl"
                data-testid="patient-id-value"
              >
                {profile.patient_code}
              </p>
              <div className="mt-3 flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 border-white/30 bg-white/15 text-white hover:bg-white/25 hover:text-white"
                  onClick={() => void handleCopyPatientId()}
                  aria-label="Copy Patient ID"
                >
                  {copiedId ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#58e6d0]" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      Copy ID
                    </>
                  )}
                </Button>
              </div>
              <p className="mt-2.5 text-[11px] leading-snug text-white/75">
                Share at reception or when contacting the Help Desk.
              </p>
            </div>
          </div>
        </section>
      </ScrollReveal>

      {pendingProposalsCount > 0 ? (
        <div
          className="flex flex-col justify-between gap-3 rounded-xl border border-[#f7d9b5] bg-[#fef4e6] px-5 py-4 text-sm text-[#8a3a06] sm:flex-row sm:items-center"
          role="status"
        >
          <p>
            You have <span className="font-semibold">{pendingProposalsCount}</span> alternative
            appointment {pendingProposalsCount === 1 ? 'proposal' : 'proposals'} awaiting your
            explicit approval.
          </p>
          <Button asChild variant="outline" size="sm" className="shrink-0 bg-white">
            <Link to="/patient/appointments">Review proposal</Link>
          </Button>
        </div>
      ) : null}

      {pendingRequestsCount > 0 ? (
        <div
          className="flex flex-col justify-between gap-3 rounded-xl border border-[#f7d9b5] bg-[#fef4e6] px-5 py-4 text-sm text-[#8a3a06] sm:flex-row sm:items-center"
          role="status"
        >
          <p>
            You have <span className="font-semibold">{pendingRequestsCount}</span> pending legal
            identity change {pendingRequestsCount === 1 ? 'request' : 'requests'} awaiting hospital
            review. Your current verified identity remains unchanged until approved.
          </p>
          <Button asChild variant="outline" size="sm" className="shrink-0 bg-white">
            <Link to="/patient/profile#identity-requests">View requests</Link>
          </Button>
        </div>
      ) : null}

      {/* Verified Identity Details Card */}
      <ScrollReveal direction="up" delayMs={60}>
        <Card className="mf-card-interactive overflow-hidden border-[#cfe5df] bg-card">
          <div className="flex items-center justify-between gap-4 border-b border-border/70 bg-secondary/50 px-6 py-4">
            <div className="flex items-center gap-2.5 text-primary">
              <ShieldCheck className="h-5 w-5 text-[#087e75]" aria-hidden="true" />
              <p className="text-sm font-semibold">
                Identity & Contact Details (Read-only summary)
              </p>
            </div>
            <Badge variant="mint" className="hidden sm:inline-flex">
              Verified Record
            </Badge>
          </div>

          <CardContent className="p-6">
            <dl className="grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
              <ProfileField
                label="Full legal name"
                value={profile.full_legal_name}
                icon={<UserCircle className="h-3.5 w-3.5" aria-hidden="true" />}
              />
              <ProfileField
                label="Date of birth"
                value={formatDateOfBirth(profile.date_of_birth)}
                icon={<CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />}
              />
              <div className="space-y-1">
                <dt className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Email address</span>
                </dt>
                <dd className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                  <span className="break-all">{profile.email ?? 'Not provided'}</span>
                  {profile.email_verified ? (
                    <Badge variant="mint" className="px-2 py-0 text-[10px]">
                      Verified
                    </Badge>
                  ) : null}
                </dd>
              </div>
              <ProfileField
                label="Mobile number"
                value={profile.mobile_number}
                icon={<Phone className="h-3.5 w-3.5" aria-hidden="true" />}
              />
              <ProfileField label="Gender" value={profile.gender} />
              <ProfileField
                label="Blood group"
                value={profile.blood_group}
                icon={<Droplets className="h-3.5 w-3.5" aria-hidden="true" />}
              />
              <div className="sm:col-span-2 lg:col-span-2">
                <ProfileField
                  label="Address"
                  value={formattedAddress}
                  icon={<MapPin className="h-3.5 w-3.5" aria-hidden="true" />}
                />
              </div>
              <ProfileField
                label="Emergency contact"
                value={emergencySummary}
                icon={<Users className="h-3.5 w-3.5" aria-hidden="true" />}
              />
            </dl>
          </CardContent>
        </Card>
      </ScrollReveal>

      {/* Live appointments summary & documents shortcut */}
      <StaggerContainer className="grid gap-6 md:grid-cols-2" staggerMs={90}>
        <Card className="mf-card-interactive h-full border-[#cfe5df]">
          <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-primary">
                <CalendarClock className="h-5 w-5" aria-hidden="true" />
                <CardTitle className="text-base">
                  Upcoming Appointments ({upcomingAppointments.length})
                </CardTitle>
              </div>
              <CardDescription>
                All times shown in IST (Asia/Kolkata). Confirmations and reminders are sent to your
                verified email.
              </CardDescription>
            </div>
            <Button asChild variant="outline" size="sm" className="shrink-0">
              <Link to="/patient/appointments">
                Manage
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {upcomingAppointments.length === 0 ? (
              <div className="space-y-3 rounded-lg border border-dashed border-border bg-background/70 px-4 py-6 text-center text-sm text-muted-foreground">
                <p>You have no upcoming appointments scheduled right now.</p>
                <Button asChild size="sm">
                  <Link to="/patient/appointments">Book an appointment</Link>
                </Button>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {upcomingAppointments.slice(0, 3).map((a) => (
                  <li key={a.id} className="space-y-1 py-3 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={appointmentBadgeVariant(a.status)}>
                        {formatAppointmentStatusLabel(a.status)}
                      </Badge>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {a.appointment_code}
                      </span>
                      {a.requires_reassignment ? (
                        <Badge variant="warning">Needs reassignment</Badge>
                      ) : null}
                    </div>
                    <p className="text-sm font-semibold text-primary">
                      {a.doctor_name} · {a.department_name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatSlotDateTime(a.slot_start)} ({a.duration_minutes}m)
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-primary">
                <FileText className="h-5 w-5" aria-hidden="true" />
                <CardTitle className="text-base">Medical Documents</CardTitle>
              </div>
              <CardDescription>
                Upload PDF, JPG, JPEG, or PNG records (max 10 MB) to private encrypted storage.
              </CardDescription>
            </div>
            <Button asChild variant="outline" size="sm" className="shrink-0">
              <Link to="/patient/documents">
                Manage
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            <div className="space-y-3 rounded-lg border border-dashed border-border bg-background/70 px-4 py-6 text-center text-sm text-muted-foreground">
              <p>Access your documents safely through short-lived 60-second signed links.</p>
              <Button asChild size="sm" variant="outline">
                <Link to="/patient/documents">Open my documents</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </StaggerContainer>
    </div>
  );
}
