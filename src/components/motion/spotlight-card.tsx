import { useRef, type ReactNode, type PointerEvent } from 'react';
import { cn } from '@/lib/utils';

interface SpotlightCardProps {
  children: ReactNode;
  className?: string;
  spotlightColor?: string;
  tilt?: boolean;
}

/**
 * Interactive card wrapper with a GPU-accelerated cursor-tracking spotlight sheen
 * and subtle 3D perspective tilt. Uses CSS custom properties for zero React re-renders
 * and respects prefers-reduced-motion.
 */
export function SpotlightCard({
  children,
  className,
  spotlightColor = 'rgba(255, 255, 255, 0.34)',
  tilt = true,
}: SpotlightCardProps) {
  const ref = useRef<HTMLDivElement>(null);

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    const el = ref.current;
    if (!el) return;
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    el.style.setProperty('--mf-mx', `${x}px`);
    el.style.setProperty('--mf-my', `${y}px`);
    el.style.setProperty('--mf-spot-opacity', '1');

    if (tilt) {
      const rx = (y / rect.height - 0.5) * -6;
      const ry = (x / rect.width - 0.5) * 6;
      el.style.setProperty('--mf-rx', `${rx.toFixed(2)}deg`);
      el.style.setProperty('--mf-ry', `${ry.toFixed(2)}deg`);
    }
  };

  const handlePointerLeave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--mf-spot-opacity', '0');
    el.style.setProperty('--mf-rx', '0deg');
    el.style.setProperty('--mf-ry', '0deg');
  };

  return (
    <div
      ref={ref}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={cn('mf-spotlight-card relative', className)}
      style={
        {
          '--mf-spot-color': spotlightColor,
        } as React.CSSProperties
      }
    >
      <div
        aria-hidden="true"
        className="mf-spotlight-overlay pointer-events-none absolute inset-0 rounded-[inherit]"
      />
      {children}
    </div>
  );
}
