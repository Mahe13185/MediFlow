import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface PageTransitionProps {
  routeKey: string;
  children: ReactNode;
  className?: string;
}

export function PageTransition({ routeKey, children, className }: PageTransitionProps) {
  return (
    <div key={routeKey} className={cn('mf-page-enter', className)}>
      {children}
    </div>
  );
}
