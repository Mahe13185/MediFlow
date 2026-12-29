import { Activity, ShieldCheck, Stethoscope } from 'lucide-react';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { PhaseNotice } from '@/components/shared/phase-notice';
import { StatCard } from '@/components/shared/stat-card';
import { Badge } from '@/components/ui/badge';

export function AdminOverviewPage() {
  return (
    <div className="space-y-8">
      <PageHeader
        badge={<Badge variant="mint">Admin Portal Shell</Badge>}
        title="Hospital Administration"
        description="Govern doctor onboarding, safe deactivation reassignments, staff accounts, notification health, and append-only audit logs."
      />

      <PhaseNotice message="Admin workflows, reassignment queues, notification retry monitors, and audit log viewers will connect to server-enforced APIs in Phases 6, 8, and 10." />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Pending Onboarding"
          value="—"
          helper="Connected in Phase 6/10"
          icon={<Stethoscope className="h-5 w-5" />}
        />
        <StatCard
          label="Failed Notifications"
          value="—"
          helper="Connected in Phase 8/10"
          icon={<Activity className="h-5 w-5" />}
        />
        <StatCard
          label="Audit Events"
          value="—"
          helper="Append-only ledger in Phase 3/10"
          icon={<ShieldCheck className="h-5 w-5" />}
        />
      </div>

      <EmptyState
        icon={<ShieldCheck className="h-6 w-6" />}
        title="Administration console not yet connected"
        description="Doctor onboarding review, deactivation handling, and read-only audit logs will appear here in Phase 10."
      />
    </div>
  );
}
