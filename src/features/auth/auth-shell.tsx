import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { BrandLogo } from '@/components/shared/brand-logo';

interface AuthShellProps {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}

export function AuthShell({ title, subtitle, children, footer, wide = false }: AuthShellProps) {
  return (
    <div className="min-h-[calc(100vh-8rem)] bg-gradient-to-b from-secondary/50 via-background to-background px-4 py-10 sm:px-6 sm:py-14">
      <div className={wide ? 'mx-auto max-w-2xl' : 'mx-auto max-w-md'}>
        <div className="mb-8 flex flex-col items-center text-center">
          <Link to="/" aria-label="MediFlow home" className="mb-5">
            <BrandLogo size="lg" showTagline />
          </Link>
          <h1 className="text-2xl font-bold tracking-tight text-primary sm:text-3xl">{title}</h1>
          <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted-foreground">{subtitle}</p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-6 shadow-[var(--shadow-card)] sm:p-8">
          {children}
        </div>

        {footer ? (
          <div className="mt-6 text-center text-sm text-muted-foreground">{footer}</div>
        ) : null}

        <div className="mt-6 flex items-center justify-center gap-2 text-xs text-muted-foreground">
          <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          <span>Protected by server-side authentication and database access controls.</span>
        </div>
      </div>
    </div>
  );
}
