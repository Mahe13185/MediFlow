import type * as React from 'react';
import { AnimatedCounter } from '@/components/motion/animated-counter';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface StatCardProps {
  label: string;
  value: string;
  helper?: string;
  icon?: React.ReactNode;
  className?: string;
}

export function StatCard({ label, value, helper, icon, className }: StatCardProps) {
  return (
    <Card
      className={cn(
        'group mf-card-interactive relative overflow-hidden border-[#cfe5df] bg-card',
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-[#073b3a] via-[#087e75] to-[#19c6b0] opacity-80 transition-opacity duration-200 group-hover:opacity-100"
      />
      <CardContent className="flex items-start justify-between gap-4 p-5 pt-6">
        <div className="min-w-0 space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#66817c]">
            {label}
          </p>
          <p className="truncate text-2xl font-bold tracking-tight text-primary sm:text-[1.7rem]">
            <AnimatedCounter value={value} />
          </p>
          {helper ? <p className="text-xs leading-snug text-muted-foreground">{helper}</p> : null}
        </div>
        {icon ? (
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#e5f8f3] to-[#ccf2e8] text-[#087e75] shadow-[inset_0_1px_0_rgba(255,255,255,0.8)] transition-transform duration-200 group-hover:scale-105 group-hover:text-[#073b3a]">
            {icon}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
