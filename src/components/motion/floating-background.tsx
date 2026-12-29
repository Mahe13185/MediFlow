import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

interface FloatingBackgroundProps {
  variant?: 'portal' | 'hero';
  className?: string;
}

export function FloatingBackground({ variant = 'portal', className }: FloatingBackgroundProps) {
  const [scrollOffset, setScrollOffset] = useState(0);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    ) {
      return;
    }

    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        setScrollOffset(Math.min(window.scrollY * 0.08, 48));
        ticking = false;
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  if (variant === 'hero') {
    return (
      <div
        aria-hidden="true"
        className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
      >
        <div className="mf-grid-pattern absolute inset-0 opacity-50" />
        <div
          style={{ transform: `translate3d(0, ${scrollOffset}px, 0)` }}
          className="absolute -right-20 -top-24 h-80 w-80 rounded-full bg-[#F4C8DB]/22 blur-3xl transition-transform duration-300"
        />
        <div
          style={{ transform: `translate3d(0, ${-scrollOffset * 0.6}px, 0)` }}
          className="mf-float absolute -bottom-24 left-10 h-64 w-64 rounded-full bg-[#B8D4F8]/20 blur-3xl"
        />
        <div className="mf-float-slow absolute right-1/4 top-1/4 h-24 w-24 rounded-full border border-[#F4C8DB]/25 bg-white/5" />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none fixed inset-0 -z-10 overflow-hidden', className)}
    >
      <div className="mf-dot-pattern absolute inset-0 opacity-45" />
      <div
        style={{ transform: `translate3d(0, ${scrollOffset}px, 0)` }}
        className="absolute right-[-6rem] top-10 h-80 w-80 rounded-full bg-[#F4C8DB]/28 blur-3xl"
      />
      <div
        style={{ transform: `translate3d(0, ${-scrollOffset * 0.5}px, 0)` }}
        className="mf-float absolute bottom-[-5rem] left-[16%] h-72 w-72 rounded-full bg-[#B8D4F8]/25 blur-3xl"
      />
    </div>
  );
}
