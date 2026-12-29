import { Headphones, Mail, Search } from 'lucide-react';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { PhaseNotice } from '@/components/shared/phase-notice';
import { StatCard } from '@/components/shared/stat-card';
import { Badge } from '@/components/ui/badge';

export function HelpDeskOverviewPage() {
  return (
    <div className="space-y-8">
      <PageHeader
        badge={<Badge variant="mint">Help Desk Portal Shell</Badge>}
        title="Help Desk Operations"
        description="Assist patients with lookup, booking, rescheduling, cancellations, support tickets, and templated email outreach."
      />

      <PhaseNotice message="Help Desk medical document access (Q12) and patient-initiated support tickets (Q13) await client confirmation. Default design restricts documents to metadata only." />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Open Tickets"
          value="—"
          helper="Connected in Phase 10"
          icon={<Headphones className="h-5 w-5" />}
        />
        <StatCard
          label="Patient Lookup"
          value="Ready"
          helper="Minimum-necessary RPC in Phase 10"
          icon={<Search className="h-5 w-5" />}
        />
        <StatCard
          label="Outbound Emails"
          value="—"
          helper="Logged via outbox in Phase 8/10"
          icon={<Mail className="h-5 w-5" />}
        />
      </div>

      <EmptyState
        icon={<Headphones className="h-6 w-6" />}
        title="Support workspace not yet connected"
        description="Patient identification, assisted appointment workflows, and ticket tracking will be built in Phase 10."
      />
    </div>
  );
}
