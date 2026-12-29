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
import { PageHeader } from '@/components/shared/page-header';
import { StatCard } from '@/components/shared/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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

  return (
    <div className="space-y-8">
      <PageHeader
        badge={<Badge variant="mint">Admin Portal</Badge>}
        title="Hospital Administration"
        description="Live operational overview covering doctors, patients, appointments, resolution tasks, notification health, audit logs, and hospital settings."
        actions={
          <Button type="button" variant="outline" onClick={() => void load()}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Refresh
          </Button>
        }
      />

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
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
        </div>
      ) : stats ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Today's Appointments"
            value={String(stats.todays_appointments)}
            helper="IST hospital day"
            icon={<CalendarClock className="h-5 w-5" />}
          />
          <StatCard
            label="Active Patients"
            value={String(stats.active_patients)}
            helper={`${stats.active_doctors} active doctors`}
            icon={<Users className="h-5 w-5" />}
          />
          <StatCard
            label="Pending Reviews"
            value={String(
              stats.pending_doctor_applications +
                stats.pending_credential_requests +
                stats.pending_identity_requests,
            )}
            helper={`${stats.pending_doctor_applications} onboarding · ${stats.pending_identity_requests} identity · ${stats.pending_credential_requests} credential`}
            icon={<Stethoscope className="h-5 w-5" />}
          />
          <StatCard
            label="Attention Needed"
            value={String(stats.failed_notifications + stats.open_resolution_tasks)}
            helper={`${stats.open_resolution_tasks} resolution tasks · ${stats.failed_notifications} email alerts`}
            icon={<Activity className="h-5 w-5" />}
          />
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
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
            className="flex flex-col justify-between gap-4 rounded-xl border border-[#c5e6dc] bg-secondary/45 p-5"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-primary">
                {card.icon}
                <p className="text-sm font-semibold">{card.title}</p>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">{card.desc}</p>
            </div>
            <Button asChild size="sm" variant="outline" className="w-fit bg-white">
              <Link to={card.to}>
                {card.cta}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
