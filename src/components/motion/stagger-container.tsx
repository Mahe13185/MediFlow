import { Children, type ReactNode } from 'react';
import { ScrollReveal } from '@/components/motion/scroll-reveal';
import { cn } from '@/lib/utils';

interface StaggerContainerProps {
  children: ReactNode;
  staggerMs?: number;
  baseDelayMs?: number;
  className?: string;
}

export function StaggerContainer({
  children,
  staggerMs = 70,
  baseDelayMs = 0,
  className,
}: StaggerContainerProps) {
  const items = Children.toArray(children);

  return (
    <div className={cn(className)}>
      {items.map((child, idx) => (
        <ScrollReveal key={idx} direction="up" delayMs={baseDelayMs + idx * staggerMs}>
          {child}
        </ScrollReveal>
      ))}
    </div>
  );
}
