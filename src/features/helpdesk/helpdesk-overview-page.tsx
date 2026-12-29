import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  Headphones,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { FloatingBackground } from '@/components/motion/floating-background';
import { ScrollReveal } from '@/components/motion/scroll-reveal';
import { StaggerContainer } from '@/components/motion/stagger-container';
import { PhaseNotice } from '@/components/shared/phase-notice';
import { StatCard } from '@/components/shared/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  fetchHelpDeskDashboardStats,
  type HelpDeskDashboardStats,
} from '@/features/admin/admin-api';

export function HelpDeskOverviewPage() {
  const [stats, setStats] = useState<HelpDeskDashboardStats | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const res = await fetchHelpDeskDashboardStats();
    if (!res.ok || !res.data) {
      setError(res.error ?? 'Unable to load Help Desk overview.');
    } else {
      setStats(res.data);
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-8">
      <ScrollReveal direction="fade">
        <section className="mf-hero-gradient relative overflow-hidden rounded-3xl p-6 text-white shadow-[var(--shadow-card)] sm:p-8">
          <FloatingBackground variant="hero" />
          <div className="relative z-10 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <div className="space-y-2.5">
              <Badge className="border-[#F4C8DB]/45 bg-white/12 text-[#FBEAF2]">
                <span className="mf-live-dot inline-block h-1.5 w-1.5 rounded-full bg-[#F4C8DB]" />
                Help Desk Portal
              </Badge>
              <h1 className="text-2xl font-bold tracking-tight text-white sm:text-4xl">
                Help Desk Operations
              </h1>
              <p className="max-w-2xl text-sm text-white/85 sm:text-base">
                Look up patients, register walk-ins without email, check in arrivals, assist with
                scheduling, and review identity-change requests.
              </p>
            </div>
            <Button
              variant="outline"
              className="shrink-0 border-white/30 bg-white/10 text-white hover:border-[#F4C8DB] hover:bg-white/20 hover:text-white"
              onClick={() => void load()}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Refresh
            </Button>
          </div>
        </section>
      </ScrollReveal>

      {error ? (
        <Card className="border-[#f3c6c2] bg-[#fef1f0]/60">
          <CardContent
            className="flex flex-col justify-between gap-3 p-5 text-sm text-[#9b1c1c] sm:flex-row sm:items-center"
            role="alert"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
            <Button size="sm" variant="outline" className="bg-white" onClick={() => void load()}>
              Retry
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true">
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
        </div>
      ) : stats ? (
        <StaggerContainer className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" staggerMs={70}>
          <StatCard
            tone="yellow"
            label="Today's Appointments"
            value={String(stats.todays_appointments)}
            helper={`${stats.awaiting_checkin} awaiting check-in`}
            icon={<CalendarClock className="h-5 w-5" />}
          />
          <StatCard
            tone="sage"
            label="Active Patients"
            value={String(stats.active_patients)}
            helper="Online & walk-in records"
            icon={<Users className="h-5 w-5" />}
          />
          <StatCard
            tone="blush"
            label="Identity Requests"
            value={String(stats.pending_identity_requests)}
            helper="Pending verification"
            icon={<ShieldCheck className="h-5 w-5" />}
          />
          <StatCard
            tone="sky"
            label="Resolution Tasks"
            value={String(stats.open_resolution_tasks)}
            helper="Leave/deactivation follow-ups"
            icon={<Headphones className="h-5 w-5" />}
          />
        </StaggerContainer>
      ) : null}

      <StaggerContainer className="grid gap-4 md:grid-cols-3" staggerMs={75}>
        <div className="group mf-card-interactive flex h-full flex-col justify-between gap-4 rounded-2xl border border-[#DFE3F0] bg-card p-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5 text-primary">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-secondary text-[#232A60] transition-transform duration-200 group-hover:scale-105">
                <Search className="h-4 w-4" aria-hidden="true" />
              </div>
              <p className="text-sm font-semibold">Patient Lookup & Walk-Ins</p>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Find patients by ID, name, mobile, or email. Register walk-in patients without email
              and book assisted appointments.
            </p>
          </div>
          <Button asChild size="sm" className="w-fit">
            <Link to="/helpdesk/lookup">
              Open lookup
              <ArrowRight
                className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1"
                aria-hidden="true"
              />
            </Link>
          </Button>
        </div>

        <div className="group mf-card-interactive flex h-full flex-col justify-between gap-4 rounded-2xl border border-[#DFE3F0] bg-card p-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5 text-primary">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-secondary text-[#232A60] transition-transform duration-200 group-hover:scale-105">
                <CalendarClock className="h-4 w-4" aria-hidden="true" />
              </div>
              <p className="text-sm font-semibold">Appointment Operations</p>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Manually check in arrived patients and assist with cancellations or reassignments.
            </p>
          </div>
          <Button asChild size="sm" variant="outline" className="w-fit">
            <Link to="/helpdesk/appointments">
              Open queue
              <ArrowRight
                className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1"
                aria-hidden="true"
              />
            </Link>
          </Button>
        </div>

        <div className="group mf-card-interactive flex h-full flex-col justify-between gap-4 rounded-2xl border border-[#DFE3F0] bg-card p-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5 text-primary">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-secondary text-[#232A60] transition-transform duration-200 group-hover:scale-105">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </div>
              <p className="text-sm font-semibold">Identity-Change Review</p>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Approve or reject patient requests to update legal names or dates of birth.
            </p>
          </div>
          <Button asChild size="sm" variant="outline" className="w-fit">
            <Link to="/helpdesk/identity-requests">
              Open reviews
              <ArrowRight
                className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1"
                aria-hidden="true"
              />
            </Link>
          </Button>
        </div>
      </StaggerContainer>

      <ScrollReveal direction="up" delayMs={80}>
        <PhaseNotice message="Support ticket threads (Decision 13) and outbound custom outreach emails are deferred to a future release. Admin-only settings, audit logs, and notification retries remain restricted to Administrators." />
      </ScrollReveal>
    </div>
  );
}
