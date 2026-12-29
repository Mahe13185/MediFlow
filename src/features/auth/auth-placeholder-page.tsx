import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { PhaseNotice } from '@/components/shared/phase-notice';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function AuthPlaceholderPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-12 sm:px-6 lg:px-8">
      <PageHeader
        badge={<Badge variant="mint">Planned • Phase 4</Badge>}
        title="Authentication & Authorization"
        description="Secure sign-in, patient registration, email verification, and password reset will be implemented using Supabase Auth in Phase 4."
      />
      <PhaseNotice message="No login form or mock session is rendered here to avoid fake authentication behavior." />
      <EmptyState
        icon={<Lock className="h-6 w-6" />}
        title="Not yet implemented"
        description="Authentication, Row Level Security policies, and role-based route protection are scheduled after Phase 3 database migrations."
        action={
          <Button asChild variant="outline">
            <Link to="/">Return home</Link>
          </Button>
        }
      />
    </div>
  );
}
