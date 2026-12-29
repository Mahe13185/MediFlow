import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  CalendarClock,
  RefreshCw,
  Settings,
  ShieldCheck,
  Stethoscope,
  Users,
} from 'lucide-react';
import { FloatingBackground } from '@/components/motion/floating-background';
import { ScrollReveal } from '@/components/motion/scroll-reveal';
import { StaggerContainer } from '@/components/motion/stagger-container';
import { StatCard } from '@/components/shared/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { fetchAdminDashboardStats, type AdminDashboardStats } from '@/features/admin/admin-api';

export function AdminOverviewPage() {
  const [stats, setStats] = useState<AdminDashboardStats | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const res = await fetchAdminDashboardStats();
    if (!res.ok || !res.data) {
      setError(res.error ?? 'Unable to load operational metrics.');
    } else {
      setStats(res.data);
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const totalPending = stats
    ? stats.pending_doctor_applications +
      stats.pending_credential_requests +
      stats.pending_identity_requests
    : 0;
  const maxQueue = Math.max(totalPending, 1);

  return (
    <div className="space-y-8">
      <ScrollReveal direction="fade">
        <section className="mf-hero-gradient relative overflow-hidden rounded-3xl p-6 text-white shadow-[var(--shadow-card)] sm:p-8">
          <FloatingBackground variant="hero" />
          <div className="relative z-10 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <div className="space-y-2.5">
              <Badge className="border-[#F4C8DB]/45 bg-white/12 text-[#FBEAF2]">
                <span className="mf-live-dot inline-block h-1.5 w-1.5 rounded-full bg-[#F4C8DB]" />
                Admin Portal
              </Badge>
              <h1 className="text-2xl font-bold tracking-tight text-white sm:text-4xl">
                Hospital Administration
              </h1>
              <p className="max-w-2xl text-sm text-white/85 sm:text-base">
                Live operational overview covering doctors, patients, appointments, resolution
                tasks, notification health, audit logs, and hospital settings.
              </p>
            </div>
            <Button
              type="button"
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
        <>
          <StaggerContainer className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" staggerMs={70}>
            <StatCard
              tone="yellow"
              label="Today's Appointments"
              value={String(stats.todays_appointments)}
              helper="IST hospital day"
              icon={<CalendarClock className="h-5 w-5" />}
            />
            <StatCard
              tone="sage"
              label="Active Patients"
              value={String(stats.active_patients)}
              helper={`${stats.active_doctors} active doctors`}
              icon={<Users className="h-5 w-5" />}
            />
            <StatCard
              tone="blush"
              label="Pending Reviews"
              value={String(totalPending)}
              helper={`${stats.pending_doctor_applications} onboarding · ${stats.pending_identity_requests} identity · ${stats.pending_credential_requests} credential`}
              icon={<Stethoscope className="h-5 w-5" />}
            />
            <StatCard
              tone="sky"
              label="Attention Needed"
              value={String(stats.failed_notifications + stats.open_resolution_tasks)}
              helper={`${stats.open_resolution_tasks} resolution tasks · ${stats.failed_notifications} email alerts`}
              icon={<Activity className="h-5 w-5" />}
            />
          </StaggerContainer>

          <ScrollReveal direction="up" delayMs={60}>
            <Card className="border-[#DFE3F0]">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Review Queue Breakdown (Live Data)</CardTitle>
                <CardDescription>
                  Distribution across doctor onboarding, patient identity, and credential updates.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-3">
                {[
                  {
                    label: 'Doctor Onboarding',
                    count: stats.pending_doctor_applications,
                    barClass: 'from-[#232A60] to-[#3B4591]',
                  },
                  {
                    label: 'Identity Requests',
                    count: stats.pending_identity_requests,
                    barClass: 'from-[#F4C8DB] to-[#E99BC0]',
                  },
                  {
                    label: 'Credential Updates',
                    count: stats.pending_credential_requests,
                    barClass: 'from-[#B8D4F8] to-[#74A7EE]',
                  },
                ].map((bar) => (
                  <div key={bar.label} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-foreground">{bar.label}</span>
                      <span className="tabular-nums font-semibold text-primary">{bar.count}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                      <div
                        className={`mf-progress-fill h-full rounded-full bg-gradient-to-r ${bar.barClass}`}
                        style={{
                          width:
                            totalPending === 0
                              ? '0%'
                              : `${Math.max(Math.round((bar.count / maxQueue) * 100), bar.count > 0 ? 12 : 0)}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </ScrollReveal>
        </>
      ) : null}

      <StaggerContainer className="grid gap-4 md:grid-cols-2 lg:grid-cols-3" staggerMs={65}>
        {[
          {
            title: 'Patient Lookup & Walk-Ins',
            desc: 'Search patient records, view appointments, assist scheduling, and register walk-in patients without email.',
            to: '/admin/patients',
            cta: 'Manage patients',
            icon: <Users className="h-4 w-4" aria-hidden="true" />,
          },
          {
            title: 'Doctor Onboarding',
            desc: 'Approve or reject doctor applications and run idempotent server-side provisioning.',
            to: '/admin/doctors',
            cta: 'Review doctors',
            icon: <Stethoscope className="h-4 w-4" aria-hidden="true" />,
          },
          {
            title: 'Credentials, Schedules & Leave',
            desc: 'Review credential changes, monitor schedules/holidays, and manage resolution tasks.',
            to: '/admin/doctor-operations',
            cta: 'Open console',
            icon: <CalendarClock className="h-4 w-4" aria-hidden="true" />,
          },
          {
            title: 'Identity-Change Requests',
            desc: 'Review patient requests to update legal names or dates of birth with audit logging.',
            to: '/admin/identity-requests',
            cta: 'Open queue',
            icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />,
          },
          {
            title: 'Notification Health',
            desc: 'Inspect delivery statuses, permanent failures, and trigger audited manual retries.',
            to: '/admin/notifications',
            cta: 'Monitor emails',
            icon: <Activity className="h-4 w-4" aria-hidden="true" />,
          },
          {
            title: 'Audit Logs (Read-Only)',
            desc: stats
              ? `Inspect ${stats.audit_events} append-only governance and security events.`
              : 'Inspect append-only governance and security events.',
            to: '/admin/audit-logs',
            cta: 'View audit logs',
            icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />,
          },
          {
            title: 'Hospital Settings',
            desc: 'Update operating hours, slot grid, buffer, advance window, and document limits.',
            to: '/admin/settings',
            cta: 'Configure settings',
            icon: <Settings className="h-4 w-4" aria-hidden="true" />,
          },
        ].map((card) => (
          <div
            key={card.to}
            className="group mf-card-interactive flex h-full flex-col justify-between gap-4 rounded-2xl border border-[#DFE3F0] bg-card p-5"
          >
            <div className="space-y-2">
              <div className="flex items-center gap-2.5 text-primary">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-secondary text-[#232A60] transition-transform duration-200 group-hover:scale-105">
                  {card.icon}
                </div>
                <p className="text-sm font-semibold">{card.title}</p>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">{card.desc}</p>
            </div>
            <Button asChild size="sm" variant="outline" className="w-fit">
              <Link to={card.to}>
                {card.cta}
                <ArrowRight
                  className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1"
                  aria-hidden="true"
                />
              </Link>
            </Button>
          </div>
        ))}
      </StaggerContainer>
    </div>
  );
}
