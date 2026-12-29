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
import { PageHeader } from '@/components/shared/page-header';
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
      <PageHeader
        badge={<Badge variant="mint">Help Desk Portal</Badge>}
        title="Help Desk Operations"
        description="Look up patients, register walk-ins without email, check in arrivals, assist with scheduling, and review identity-change requests."
        actions={
          <Button variant="outline" onClick={() => void load()}>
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
            helper={`${stats.awaiting_checkin} awaiting check-in`}
            icon={<CalendarClock className="h-5 w-5" />}
          />
          <StatCard
            label="Active Patients"
            value={String(stats.active_patients)}
            helper="Online & walk-in records"
            icon={<Users className="h-5 w-5" />}
          />
          <StatCard
            label="Identity Requests"
            value={String(stats.pending_identity_requests)}
            helper="Pending verification"
            icon={<ShieldCheck className="h-5 w-5" />}
          />
          <StatCard
            label="Resolution Tasks"
            value={String(stats.open_resolution_tasks)}
            helper="Leave/deactivation follow-ups"
            icon={<Headphones className="h-5 w-5" />}
          />
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-3">
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#c5e6dc] bg-secondary/45 p-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-primary">
              <Search className="h-4 w-4" aria-hidden="true" />
              <p className="text-sm font-semibold">Patient Lookup & Walk-Ins</p>
            </div>
            <p className="text-xs text-muted-foreground">
              Find patients by ID, name, mobile, or email. Register walk-in patients without email
              and book assisted appointments.
            </p>
          </div>
          <Button asChild size="sm" className="w-fit">
            <Link to="/helpdesk/lookup">
              Open lookup
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>

        <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#c5e6dc] bg-secondary/45 p-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-primary">
              <CalendarClock className="h-4 w-4" aria-hidden="true" />
              <p className="text-sm font-semibold">Appointment Operations</p>
            </div>
            <p className="text-xs text-muted-foreground">
              Manually check in arrived patients and assist with cancellations or reassignments.
            </p>
          </div>
          <Button asChild size="sm" variant="outline" className="w-fit bg-white">
            <Link to="/helpdesk/appointments">
              Open queue
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>

        <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#c5e6dc] bg-secondary/45 p-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-primary">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <p className="text-sm font-semibold">Identity-Change Review</p>
            </div>
            <p className="text-xs text-muted-foreground">
              Approve or reject patient requests to update legal names or dates of birth.
            </p>
          </div>
          <Button asChild size="sm" variant="outline" className="w-fit bg-white">
            <Link to="/helpdesk/identity-requests">
              Open reviews
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </div>

      <PhaseNotice message="Support ticket threads (Decision 13) and outbound custom outreach emails are deferred to a future release. Admin-only settings, audit logs, and notification retries remain restricted to Administrators." />
    </div>
  );
}
