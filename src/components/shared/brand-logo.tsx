import { cn } from '@/lib/utils';

interface BrandLogoProps {
  className?: string;
  showTagline?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

const sizeClasses = {
  sm: { box: 'h-8 w-8 rounded-lg', text: 'text-base', icon: 'h-4 w-4' },
  md: { box: 'h-9 w-9 rounded-xl', text: 'text-lg', icon: 'h-5 w-5' },
  lg: { box: 'h-11 w-11 rounded-xl', text: 'text-2xl', icon: 'h-6 w-6' },
};

/**
 * Original MediFlow geometric emblem — calm connected care mark.
 */
export function BrandLogo({ className, showTagline = false, size = 'md' }: BrandLogoProps) {
  const s = sizeClasses[size];

  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex shrink-0 items-center justify-center bg-primary text-white shadow-xs',
          s.box,
        )}
      >
        <svg viewBox="0 0 24 24" fill="none" className={s.icon}>
          <path
            d="M4 12h4.2l2.1-4.5 3.4 9 2.1-4.5H20"
            stroke="#07C4A9"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle
            cx="12"
            cy="12"
            r="9.2"
            stroke="currentColor"
            strokeOpacity="0.28"
            strokeWidth="1.5"
          />
        </svg>
      </span>
      <span className="flex flex-col leading-none">
        <span
          className={cn('font-[var(--font-display)] font-bold tracking-tight text-primary', s.text)}
        >
          MediFlow
        </span>
        {showTagline ? (
          <span className="mt-1 text-xs font-medium text-muted-foreground">
            Healthcare, connected.
          </span>
        ) : null}
      </span>
    </span>
  );
}
