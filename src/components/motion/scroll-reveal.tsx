import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

type RevealDirection = 'up' | 'left' | 'right' | 'scale' | 'fade';

interface ScrollRevealProps {
  children: ReactNode;
  direction?: RevealDirection;
  delayMs?: number;
  className?: string;
}

const DIRECTION_CLASS: Record<RevealDirection, string> = {
  up: 'mf-reveal-up',
  left: 'mf-reveal-left',
  right: 'mf-reveal-right',
  scale: 'mf-reveal-scale',
  fade: 'mf-reveal-fade',
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function ScrollReveal({
  children,
  direction = 'up',
  delayMs = 0,
  className,
}: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(
    () =>
      prefersReducedMotion() ||
      typeof window === 'undefined' ||
      typeof IntersectionObserver === 'undefined',
  );

  useEffect(() => {
    if (visible) return;
    const node = ref.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -30px 0px' },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <div
      ref={ref}
      style={delayMs > 0 && visible ? { transitionDelay: `${delayMs}ms` } : undefined}
      className={cn('mf-reveal', DIRECTION_CLASS[direction], visible && 'is-visible', className)}
    >
      {children}
    </div>
  );
}
