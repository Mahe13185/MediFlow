import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function RouteErrorFallback() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center bg-background p-6">
      <div className="max-w-md rounded-xl border border-border bg-card p-8 text-center shadow-[var(--shadow-card)]">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[#fef1f0] text-[#b42318]">
          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="text-xl font-bold text-primary">Unable to load view</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          A display error occurred while rendering this route. Try returning home.
        </p>
        <Button asChild className="mt-6">
          <Link to="/">Return to MediFlow home</Link>
        </Button>
      </div>
    </div>
  );
}
