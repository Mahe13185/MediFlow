import { CalendarClock, FileText, UserCircle } from 'lucide-react';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { PhaseNotice } from '@/components/shared/phase-notice';
import { StatCard } from '@/components/shared/stat-card';
import { Badge } from '@/components/ui/badge';

export function PatientOverviewPage() {
  return (
    <div className="space-y-8">
      <PageHeader
        badge={<Badge variant="mint">Patient Portal Shell</Badge>}
        title="Welcome to MediFlow"
        description="Manage your appointments, profile, and permitted documents in one calm workspace."
      />

      <PhaseNotice message="Live patient profile, appointment booking, and document access arrive in Phases 5, 7, 9, and 11 once client questions Q1–Q4, Q8–Q10, and Q18 are confirmed." />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Upcoming Appointments"
          value="—"
          helper="Connected in Phase 7/9"
          icon={<CalendarClock className="h-5 w-5" />}
        />
        <StatCard
          label="Internal Patient ID"
          value="Pending"
          helper="Format awaiting Q2 sign-off"
          icon={<UserCircle className="h-5 w-5" />}
        />
        <StatCard
          label="Permitted Documents"
          value="—"
          helper="Private storage in Phase 11"
          icon={<FileText className="h-5 w-5" />}
        />
      </div>

      <EmptyState
        icon={<CalendarClock className="h-6 w-6" />}
        title="Appointment engine not yet connected"
        description="Self-service slot browsing, automatic confirmation, rescheduling, and cancellation will appear here after Phase 7."
      />
    </div>
  );
}
