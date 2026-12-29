import { Info } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PhaseNoticeProps {
  title?: string;
  message: string;
  className?: string;
}

export function PhaseNotice({
  title = 'Environment notice',
  message,
  className,
}: PhaseNoticeProps) {
  return (
    <div
      role="note"
      className={cn(
        'flex items-start gap-3 rounded-2xl border border-[#F4C8DB] bg-[#FBEAF2]/80 px-4 py-3 text-sm text-[#14193D]',
        className,
      )}
    >
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#232A60]" aria-hidden="true" />
      <p className="leading-relaxed">
        <span className="font-bold text-[#232A60]">{title}: </span>
        {message}
      </p>
    </div>
  );
}
