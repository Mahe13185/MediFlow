import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error reporting integration will be wired in Phase 12.
    // Never log patient data or credentials here.
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-background p-6">
          <div className="max-w-md rounded-xl border border-border bg-card p-8 text-center shadow-[var(--shadow-card)]">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[#fef1f0] text-[#b42318]">
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="text-xl font-bold text-primary">Something went wrong</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              An unexpected display error occurred. Reload the page to continue.
            </p>
            <Button
              type="button"
              className="mt-6"
              onClick={() => {
                this.setState({ hasError: false });
                window.location.assign('/');
              }}
            >
              Return to MediFlow home
            </Button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
