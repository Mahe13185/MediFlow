import type * as React from 'react';
import { AnimatedCounter } from '@/components/motion/animated-counter';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

type StatTone = 'default' | 'yellow' | 'sage' | 'blush' | 'sky';

const TONE_CLASSES: Record<StatTone, string> = {
  default: 'border-[#DFE3F0] bg-white',
  yellow: 'border-[#EAD663] bg-[#F7E372]',
  sage: 'border-[#9AD4AC] bg-[#B5E2C3]',
  blush: 'border-[#E9B1CA] bg-[#F4C8DB]',
  sky: 'border-[#9FC3F2] bg-[#B8D4F8]',
};

interface StatCardProps {
  label: string;
  value: string;
  helper?: string;
  icon?: React.ReactNode;
  tone?: StatTone;
  className?: string;
}

export function StatCard({
  label,
  value,
  helper,
  icon,
  tone = 'default',
  className,
}: StatCardProps) {
  return (
    <Card className={cn('group mf-pastel-tile overflow-hidden', TONE_CLASSES[tone], className)}>
      <CardContent className="flex items-start justify-between gap-4 p-5">
        <div className="min-w-0 space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#232A60]/75">
            {label}
          </p>
          <p className="truncate text-3xl font-extrabold tracking-tight text-[#14193D]">
            <AnimatedCounter value={value} />
          </p>
          {helper ? <p className="text-xs leading-snug text-[#232A60]/75">{helper}</p> : null}
        </div>
        {icon ? (
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#232A60] text-white shadow-sm transition-transform duration-200 group-hover:rotate-6 group-hover:scale-105">
            {icon}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
