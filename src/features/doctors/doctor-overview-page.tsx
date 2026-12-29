import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  Clock,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
  UserCircle,
} from 'lucide-react';
import { FloatingBackground } from '@/components/motion/floating-background';
import { ScrollReveal } from '@/components/motion/scroll-reveal';
import { StaggerContainer } from '@/components/motion/stagger-container';
import { PageHeader } from '@/components/shared/page-header';
import { StatCard } from '@/components/shared/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  appointmentBadgeVariant,
  formatAppointmentStatusLabel,
  formatSlotTime,
  listDoctorAppointments,
  type DoctorAppointmentRow,
} from '@/features/appointments/appointments-api';
import {
  fetchMyDoctorProfile,
  formatTimeShort,
  listDoctorLeaves,
  listDoctorSchedules,
  type DoctorProfileData,
} from '@/features/doctors/doctor-management-api';

function toIstDateKey(dateInput: Date | string): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function DoctorOverviewPage() {
  const [profile, setProfile] = useState<DoctorProfileData | null>(null);
  const [scheduleCount, setScheduleCount] = useState<number>(0);
  const [activeLeaveCount, setActiveLeaveCount] = useState<number>(0);
  const [appointments, setAppointments] = useState<DoctorAppointmentRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const [pRes, sRes, lRes, aRes] = await Promise.all([
      fetchMyDoctorProfile(),
      listDoctorSchedules(),
      listDoctorLeaves(),
      listDoctorAppointments(),
    ]);
    if (!pRes.ok || !pRes.data) {
      setError(pRes.error ?? 'Unable to load doctor workspace.');
    } else {
      setProfile(pRes.data);
    }
    if (sRes.ok && sRes.data) setScheduleCount(sRes.data.length);
    if (lRes.ok && lRes.data) {
      setActiveLeaveCount(lRes.data.filter((l) => !l.cancelled_at).length);
    }
    if (aRes.ok && aRes.data) setAppointments(aRes.data);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  if (isLoading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading doctor dashboard">
        <Skeleton className="h-24 w-full rounded-xl" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
        </div>
        <Skeleton className="h-44 w-full rounded-xl" />
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="space-y-6">
        <PageHeader badge={<Badge variant="mint">Doctor Portal</Badge>} title="Doctor Workspace" />
        <Card className="border-[#f3c6c2] bg-[#fef1f0]/60">
          <CardContent
            className="flex flex-col justify-between gap-3 p-5 text-sm text-[#9b1c1c] sm:flex-row sm:items-center"
            role="alert"
          >
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <p>{error ?? 'Doctor profile could not be loaded.'}</p>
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

  const todayIst = toIstDateKey(new Date());
  const todaysAppointments = appointments
    .filter((a) => toIstDateKey(a.slot_start) === todayIst)
    .sort((a, b) => new Date(a.slot_start).getTime() - new Date(b.slot_start).getTime());
  const upcomingCount = appointments.filter(
    (a) =>
      ['confirmed', 'checked_in', 'in_consultation'].includes(a.status) &&
      new Date(a.slot_end).getTime() >= Date.now(),
  ).length;

  return (
    <div className="space-y-8">
      <ScrollReveal direction="fade">
        <section className="mf-hero-gradient relative overflow-hidden rounded-3xl p-6 text-white shadow-[var(--shadow-card)] sm:p-8">
          <FloatingBackground variant="hero" />
          <div className="relative z-10 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className="border-[#58e6d0]/40 bg-white/12 text-[#e5f8f3]">
                  <span className="mf-live-dot inline-block h-1.5 w-1.5 rounded-full bg-[#58e6d0]" />
                  Doctor Portal
                </Badge>
                <Badge className="border-white/25 bg-white/10 font-mono text-white">
                  {profile.doctor_code}
                </Badge>
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-white sm:text-4xl">
                {profile.full_name}
              </h1>
              <p className="text-sm text-white/85 sm:text-base">
                {profile.specialty} · {profile.department_name} · Central hours{' '}
                {formatTimeShort(profile.operating_start_time)}–
                {formatTimeShort(profile.operating_end_time)} IST
              </p>
            </div>
            <Button
              asChild
              className="shrink-0 bg-white from-white to-white text-[#073b3a] hover:bg-[#e5f8f3] hover:from-[#e5f8f3] hover:to-[#e5f8f3]"
            >
              <Link to="/doctor/appointments">
                View consultations
                <ArrowRight
                  className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1"
                  aria-hidden="true"
                />
              </Link>
            </Button>
          </div>
        </section>
      </ScrollReveal>

      <StaggerContainer className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" staggerMs={75}>
        <StatCard
          label="Today's Consultations"
          value={String(todaysAppointments.length)}
          helper={`IST date ${todayIst}`}
          icon={<Stethoscope className="h-5 w-5" />}
        />
        <StatCard
          label="Upcoming Active"
          value={String(upcomingCount)}
          helper="Confirmed, checked-in or active"
          icon={<CalendarClock className="h-5 w-5" />}
        />
        <StatCard
          label="Schedule Windows"
          value={String(scheduleCount)}
          helper={`${profile.slot_grid_minutes}-min grid · ${profile.buffer_minutes}-min buffer`}
          icon={<Clock className="h-5 w-5" />}
        />
        <StatCard
          label="Active Leave / Holidays"
          value={String(activeLeaveCount)}
          helper={`Durations: ${profile.offered_durations_minutes.map((d) => `${d}m`).join(', ')}`}
          icon={<ShieldCheck className="h-5 w-5" />}
        />
      </StaggerContainer>

      {/* Today's schedule snapshot */}
      <ScrollReveal direction="up" delayMs={80}>
        <Card className="mf-card-interactive border-[#cfe5df]">
          <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
            <div className="space-y-1">
              <CardTitle className="text-base">Today&apos;s Assigned Consultations</CardTitle>
              <CardDescription>
                All times in IST (Asia/Kolkata). Start consultations and record outcomes manually.
              </CardDescription>
            </div>
            <Button asChild variant="outline" size="sm" className="shrink-0">
              <Link to="/doctor/appointments">Open queue</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {todaysAppointments.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border bg-background/70 px-4 py-6 text-center text-sm text-muted-foreground">
                No consultations are scheduled for today ({todayIst} IST).
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {todaysAppointments.slice(0, 5).map((a) => (
                  <li
                    key={a.id}
                    className="flex flex-col justify-between gap-2 py-3 text-sm first:pt-0 last:pb-0 sm:flex-row sm:items-center"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={appointmentBadgeVariant(a.status)}>
                          {formatAppointmentStatusLabel(a.status)}
                        </Badge>
                        <span className="font-mono text-xs text-muted-foreground">
                          {a.appointment_code}
                        </span>
                      </div>
                      <p className="font-semibold text-primary">
                        {a.patient_name}{' '}
                        <span className="font-mono text-xs font-normal text-muted-foreground">
                          ({a.patient_code})
                        </span>
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-medium text-muted-foreground">
                      {formatSlotTime(a.slot_start)} IST · {a.duration_minutes}m
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </ScrollReveal>

      <StaggerContainer className="grid gap-4 md:grid-cols-2" staggerMs={80}>
        <Card className="mf-card-interactive h-full border-[#cfe5df]">
          <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-primary">
                <UserCircle className="h-4 w-4" aria-hidden="true" />
                <p className="text-sm font-semibold">Profile & Credentials</p>
              </div>
              <p className="text-xs text-muted-foreground">
                Update contact details, bio, experience, and offered durations. Request Admin review
                for license, qualifications, or specialty.
              </p>
            </div>
            <Button asChild variant="outline" size="sm" className="shrink-0">
              <Link to="/doctor/profile">Open profile</Link>
            </Button>
          </CardContent>
        </Card>

        <Card className="border-[#c5e6dc]">
          <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-primary">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <p className="text-sm font-semibold">Schedule & Leave Protection</p>
              </div>
              <p className="text-xs text-muted-foreground">
                Schedule edits conflicting with confirmed appointments are blocked. Leave preserves
                existing bookings and opens Admin resolution tasks.
              </p>
            </div>
            <Button asChild variant="outline" size="sm" className="shrink-0">
              <Link to="/doctor/schedule">Open schedule</Link>
            </Button>
          </CardContent>
        </Card>
      </StaggerContainer>
    </div>
  );
}
