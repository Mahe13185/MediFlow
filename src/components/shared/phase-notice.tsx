import { Info } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PhaseNoticeProps {
  title?: string;
  message: string;
  className?: string;
}

export function PhaseNotice({
  title = 'Phase 2 foundation preview',
  message,
  className,
}: PhaseNoticeProps) {
  return (
    <div
      role="note"
      className={cn(
        'flex items-start gap-3 rounded-xl border border-[#c5e6dc] bg-secondary/70 px-4 py-3 text-sm text-foreground',
        className,
      )}
    >
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      <p className="leading-relaxed">
        <span className="font-semibold text-primary">{title}: </span>
        {message}
      </p>
    </div>
  );
}
