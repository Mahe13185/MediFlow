import { useEffect, useState } from 'react';

const BRAND_LETTERS = ['M', 'e', 'd', 'i', 'F', 'l', 'o', 'w'] as const;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Full-screen royal-navy opening animation modeled directly on the reference video (00:00–00:02.5):
 * 1. Faceted deep royal-navy canvas with a glowing center seed dot expanding into a vertical pill.
 * 2. Smooth white rounded V-mark arms sweep outward symmetrically.
 * 3. Two blush-pink dots bounce into place on either side of the V.
 * 4. The mark slides left as "MediFlow" sweeps in letter-by-letter from italic skew to crisp upright.
 * 5. Full-screen vertical curtain lifts upward with a soft layered edge revealing the page underneath.
 *
 * Plays once per full browser load/refresh (never replays during client-side route navigation)
 * and skips immediately when `prefers-reduced-motion: reduce` is enabled.
 */
export function SplashIntro() {
  const [phase, setPhase] = useState<'visible' | 'exit' | 'done'>(() =>
    prefersReducedMotion() ? 'done' : 'visible',
  );

  useEffect(() => {
    if (phase === 'done') return;

    const exitTimer = window.setTimeout(() => {
      setPhase('exit');
    }, 1880);

    const doneTimer = window.setTimeout(() => {
      setPhase('done');
    }, 2560);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, [phase]);

  if (phase === 'done') return null;

  return (
    <div
      aria-hidden="true"
      data-testid="splash-intro"
      className="pointer-events-none fixed inset-0 z-[100] overflow-hidden"
    >
      {/* Layered white/blush wipe ribbon that chases the navy curtain lift (video 00:02.00) */}
      <div
        className={`absolute inset-0 bg-gradient-to-b from-white via-white to-[#FBEAF2] ${
          phase === 'exit' ? 'mf-splash-curtain-trail' : 'translate-y-full'
        }`}
      />

      {/* Primary faceted Royal Navy curtain */}
      <div
        className={`absolute inset-0 flex items-center justify-center overflow-hidden bg-[#232A60] ${
          phase === 'exit' ? 'mf-splash-exit' : ''
        }`}
      >
        {/* Subtle rotating geometric satin facets */}
        <div className="mf-splash-facets absolute -inset-[25%]" />

        {/* Subtle diagonal sheen planes matching the video's ambient light */}
        <div
          className="absolute inset-0 opacity-25"
          style={{
            background:
              'linear-gradient(118deg, transparent 0%, transparent 44%, rgba(255,255,255,0.09) 44.5%, rgba(255,255,255,0.02) 64%, transparent 64.5%)',
          }}
        />
        <div
          className="absolute inset-0 opacity-20"
          style={{
            background:
              'linear-gradient(48deg, rgba(8,11,36,0.45) 0%, transparent 42%, rgba(244,200,219,0.08) 100%)',
          }}
        />

        {/* Center animated lockup */}
        <div
          className={`relative z-10 flex items-center justify-center ${
            phase === 'exit' ? 'mf-splash-lockup-exit' : ''
          }`}
        >
          {/* Stage 1–3: Bare floating V-pulse emblem (no square box, matching video 00:00.25–00:00.85) */}
          <div className="relative h-14 w-14 shrink-0 sm:h-16 sm:w-16">
            {/* Stage 1 center seed dot -> vertical pill */}
            <span className="mf-splash-seed absolute left-1/2 top-1/2 h-3.5 w-3.5 rounded-full bg-white shadow-[0_0_24px_rgba(255,255,255,0.75)]" />

            <svg
              viewBox="0 0 64 56"
              fill="none"
              className="mf-splash-v-wrap h-full w-full overflow-visible"
            >
              {/* Left arm rising from vertex */}
              <path
                d="M32 45 L14 14"
                pathLength={100}
                stroke="#FFFFFF"
                strokeWidth="11.5"
                strokeLinecap="round"
                className="mf-splash-v-arm"
              />
              {/* Right arm rising from vertex */}
              <path
                d="M32 45 L50 14"
                pathLength={100}
                stroke="#FFFFFF"
                strokeWidth="11.5"
                strokeLinecap="round"
                className="mf-splash-v-arm"
              />
              {/* Blush pink cheek dots popping in symmetrically */}
              <circle cx="11" cy="40.5" r="6.8" fill="#F4C8DB" className="mf-splash-dot-left" />
              <circle cx="53" cy="40.5" r="6.8" fill="#F4C8DB" className="mf-splash-dot-right" />
            </svg>
          </div>

          {/* Stage 4: Expanding slot slides the V left while letters sweep italic → upright */}
          <div className="mf-splash-word-slot overflow-hidden whitespace-nowrap">
            <span className="inline-flex items-baseline font-[var(--font-display)] text-4xl font-extrabold tracking-[-0.03em] text-white sm:text-6xl">
              {BRAND_LETTERS.map((char, index) => (
                <span
                  key={`${char}-${index}`}
                  className="mf-splash-letter"
                  style={{ animationDelay: `${0.94 + index * 0.055}s` }}
                >
                  {char}
                </span>
              ))}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
