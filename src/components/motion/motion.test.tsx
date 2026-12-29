import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AnimatedCounter } from '@/components/motion/animated-counter';
import { PageTransition } from '@/components/motion/page-transition';
import { ScrollReveal } from '@/components/motion/scroll-reveal';
import { SplashIntro } from '@/components/motion/splash-intro';
import { StaggerContainer } from '@/components/motion/stagger-container';

function mockReducedMotion(enabled: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: enabled && query === '(prefers-reduced-motion: reduce)',
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe('MediFlow motion primitives', () => {
  it('renders AnimatedCounter immediately for non-numeric strings and under reduced motion', () => {
    const { rerender } = render(<AnimatedCounter value="—" />);
    expect(screen.getByText('—')).toBeInTheDocument();

    mockReducedMotion(true);
    rerender(<AnimatedCounter value="42" />);
    expect(screen.getByText('42')).toBeInTheDocument();
    mockReducedMotion(false);
  });

  it('renders ScrollReveal immediately visible under prefers-reduced-motion', () => {
    mockReducedMotion(true);
    const { container } = render(
      <ScrollReveal direction="up">
        <p>Clinical summary</p>
      </ScrollReveal>,
    );
    expect(screen.getByText('Clinical summary')).toBeInTheDocument();
    expect(container.firstChild).toHaveClass('is-visible');
    mockReducedMotion(false);
  });

  it('wraps staggered cards and page transitions cleanly', () => {
    render(
      <PageTransition routeKey="/patient">
        <StaggerContainer staggerMs={60}>
          <div>Card A</div>
          <div>Card B</div>
        </StaggerContainer>
      </PageTransition>,
    );
    expect(screen.getByText('Card A')).toBeInTheDocument();
    expect(screen.getByText('Card B')).toBeInTheDocument();
  });

  it('skips SplashIntro under prefers-reduced-motion and unmounts cleanly after animation', () => {
    mockReducedMotion(true);
    const { unmount } = render(<SplashIntro />);
    expect(screen.queryByTestId('splash-intro')).not.toBeInTheDocument();
    unmount();

    vi.useFakeTimers();
    mockReducedMotion(false);
    render(<SplashIntro />);
    expect(screen.getByTestId('splash-intro')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(2600);
    });
    expect(screen.queryByTestId('splash-intro')).not.toBeInTheDocument();
    vi.useRealTimers();
  });
});
