import { cn } from '@/lib/utils';

interface MarqueeStripProps {
  items: readonly string[];
  className?: string;
}

/**
 * Smooth CSS infinite horizontal ticker that pauses on hover and degrades
 * gracefully to a static centered list under prefers-reduced-motion.
 */
export function MarqueeStrip({ items, className }: MarqueeStripProps) {
  return (
    <div
      className={cn(
        'mf-marquee-root relative w-full overflow-hidden border-y border-white/10 bg-[#080B24] py-4 text-white select-none',
        className,
      )}
    >
      <div className="mf-marquee-track flex w-max items-center gap-8">
        <div className="flex shrink-0 items-center gap-8 pr-8">
          {items.map((item) => (
            <span
              key={`a-${item}`}
              className="inline-flex items-center gap-3 whitespace-nowrap text-xs font-semibold uppercase tracking-[0.14em] text-white/85 sm:text-[13px]"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#F4C8DB]" aria-hidden="true" />
              {item}
            </span>
          ))}
        </div>
        <div aria-hidden="true" className="flex shrink-0 items-center gap-8 pr-8">
          {items.map((item) => (
            <span
              key={`b-${item}`}
              className="inline-flex items-center gap-3 whitespace-nowrap text-xs font-semibold uppercase tracking-[0.14em] text-white/85 sm:text-[13px]"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#F4C8DB]" />
              {item}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
