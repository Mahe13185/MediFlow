import { useEffect, useState } from 'react';

interface AnimatedCounterProps {
  value: string | number;
  durationMs?: number;
}

function shouldReduceMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function AnimatedCounter({ value, durationMs = 650 }: AnimatedCounterProps) {
  const raw = String(value).trim();
  const isPureInteger = /^\d+$/.test(raw);
  const target = isPureInteger ? Number(raw) : 0;

  const [display, setDisplay] = useState<string>(() =>
    !isPureInteger || shouldReduceMotion() || target === 0 ? raw : '0',
  );

  useEffect(() => {
    if (!isPureInteger || shouldReduceMotion() || target === 0) {
      setDisplay(raw);
      return;
    }

    let rafId = 0;
    const start = performance.now();

    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(elapsed / durationMs, 1);
      // Smooth ease-out cubic
      const eased = 1 - (1 - t) ** 3;
      setDisplay(String(Math.round(eased * target)));
      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [raw, isPureInteger, target, durationMs]);

  return <span className="tabular-nums">{display}</span>;
}
