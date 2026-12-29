import type * as React from 'react';
import { cn } from '@/lib/utils';

interface PageHeaderProps {
  title: string;
  description?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export function PageHeader({ title, description, badge, actions, className }: PageHeaderProps) {
  return (
    <header
      className={cn(
        'relative flex flex-col gap-4 border-b border-[#DFE3F0] pb-6 sm:flex-row sm:items-end sm:justify-between',
        className,
      )}
    >
      <div className="space-y-1.5">
        {badge ? <div className="mb-1.5">{badge}</div> : null}
        <h1 className="text-2xl font-extrabold tracking-tight text-[#14193D] sm:text-3xl">
          {title}
        </h1>
        {description ? (
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div>
      ) : null}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-[1px] left-0 h-[3px] w-20 rounded-full bg-gradient-to-r from-[#232A60] to-[#F4C8DB]"
      />
    </header>
  );
}
