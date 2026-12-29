import { cn } from '@/lib/utils';

interface BrandLogoProps {
  className?: string;
  showTagline?: boolean;
  size?: 'sm' | 'md' | 'lg';
  inverted?: boolean;
}

const sizeClasses = {
  sm: { box: 'h-8 w-8 rounded-xl', text: 'text-base', icon: 'h-4.5 w-4.5' },
  md: { box: 'h-9 w-9 rounded-xl', text: 'text-lg', icon: 'h-5 w-5' },
  lg: { box: 'h-12 w-12 rounded-2xl', text: 'text-2xl', icon: 'h-7 w-7' },
};

/**
 * Original MediFlow rounded V-pulse emblem (white + blush pink accent on Royal Navy).
 */
export function BrandLogo({
  className,
  showTagline = false,
  size = 'md',
  inverted = false,
}: BrandLogoProps) {
  const s = sizeClasses[size];

  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex shrink-0 items-center justify-center shadow-xs transition-transform duration-200 group-hover:scale-105',
          inverted ? 'bg-white text-[#232A60]' : 'bg-[#232A60] text-white',
          s.box,
        )}
      >
        <svg viewBox="0 0 28 28" fill="none" className={s.icon}>
          <path
            d="M7 9.5L12.6 20c.6 1.1 2.2 1.1 2.8 0L21 9.5"
            stroke="currentColor"
            strokeWidth="3.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="8.2" cy="19.6" r="2.6" fill="#F4C8DB" />
          <circle cx="19.8" cy="19.6" r="2.6" fill="#F4C8DB" />
        </svg>
      </span>
      <span className="flex flex-col leading-none">
        <span
          className={cn(
            'font-[var(--font-display)] font-extrabold tracking-tight',
            inverted ? 'text-white' : 'text-[#232A60]',
            s.text,
          )}
        >
          MediFlow
        </span>
        {showTagline ? (
          <span
            className={cn(
              'mt-1 text-xs font-medium',
              inverted ? 'text-white/75' : 'text-muted-foreground',
            )}
          >
            Healthcare, connected.
          </span>
        ) : null}
      </span>
    </span>
  );
}
