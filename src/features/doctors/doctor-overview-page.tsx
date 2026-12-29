import { CalendarClock, FileText, Stethoscope } from 'lucide-react';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { PhaseNotice } from '@/components/shared/phase-notice';
import { StatCard } from '@/components/shared/stat-card';
import { Badge } from '@/components/ui/badge';

export function DoctorOverviewPage() {
  return (
    <div className="space-y-8">
      <PageHeader
        badge={<Badge variant="mint">Doctor Portal Shell</Badge>}
        title="Doctor Workspace"
        description="Review assigned consultations, manage schedules or leave, and access documents scoped to your patients."
      />

      <PhaseNotice message="Schedule editing permissions (Q11), operational statuses (Q10), and historical post-visit access window (Q21) remain open for hospital confirmation." />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Today’s Consultations"
          value="—"
          helper="Connected in Phase 9"
          icon={<Stethoscope className="h-5 w-5" />}
        />
        <StatCard
          label="Schedule Windows"
          value="—"
          helper="Connected in Phase 6"
          icon={<CalendarClock className="h-5 w-5" />}
        />
        <StatCard
          label="Assigned Documents"
          value="—"
          helper="Scoped via RLS in Phase 11"
          icon={<FileText className="h-5 w-5" />}
        />
      </div>

      <EmptyState
        icon={<Stethoscope className="h-6 w-6" />}
        title="Doctor scheduling not yet connected"
        description="Approved doctors will manage assigned consultations and availability here starting in Phases 6 and 9."
      />
    </div>
  );
}
