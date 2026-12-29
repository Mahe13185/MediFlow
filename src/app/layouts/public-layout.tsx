import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { LogOut, Menu, X } from 'lucide-react';
import { ScrollProgressBar } from '@/components/motion/scroll-progress-bar';
import { BrandLogo } from '@/components/shared/brand-logo';
import { Button } from '@/components/ui/button';
import { getPortalPathForRole } from '@/features/auth/auth-types';
import { useAuth } from '@/features/auth/use-auth';
import { cn } from '@/lib/utils';

const PUBLIC_NAV = [
  { label: 'Overview', to: '/' },
  { label: 'Apply as Doctor', to: '/apply-doctor' },
  { label: 'Design System', to: '/design-system' },
];

export function PublicLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, account, signOut } = useAuth();
  const portalPath = account ? getPortalPathForRole(account.role) : '/auth/login';

  return (
    <div className="flex min-h-screen flex-col bg-white text-foreground">
      <ScrollProgressBar />

      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-[#232A60] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>

      {/* Clean header inside subtle blush-halo frame matching reference video */}
      <header className="sticky top-0 z-40 border-b border-[#F4C8DB]/40 bg-[#FBEAF2]/95 px-4 py-3 backdrop-blur sm:px-6 lg:px-8">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 rounded-full border border-white/80 bg-white px-4 shadow-[0_6px_22px_-12px_rgba(35,42,96,0.22)] sm:px-6">
          <Link to="/" aria-label="MediFlow home" className="group shrink-0">
            <BrandLogo size="sm" />
          </Link>

          <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
            {PUBLIC_NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  cn(
                    'rounded-full px-3.5 py-1.5 text-sm font-semibold transition-all duration-150',
                    isActive
                      ? 'bg-[#232A60] text-white'
                      : 'text-[#14193D] hover:bg-[#FBEAF2] hover:text-[#232A60]',
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="hidden items-center gap-2 md:flex">
            {user ? (
              <>
                <Button asChild size="sm" variant="default">
                  <Link to={portalPath}>Open Portal</Link>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => void signOut()}
                  aria-label="Sign out"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Sign out
                </Button>
              </>
            ) : (
              <>
                <Button asChild size="sm" variant="ghost">
                  <Link to="/auth/register">Register</Link>
                </Button>
                <Button asChild size="sm" variant="default">
                  <Link to="/auth/login">Sign in</Link>
                </Button>
              </>
            )}
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="md:hidden"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
        </div>

        {mobileOpen ? (
          <nav
            aria-label="Mobile navigation"
            className="mx-auto mt-2 max-w-6xl rounded-3xl border border-[#DFE3F0] bg-white p-4 shadow-lg md:hidden"
          >
            <div className="flex flex-col gap-1">
              {PUBLIC_NAV.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'rounded-full px-4 py-2.5 text-sm font-semibold',
                      isActive ? 'bg-[#232A60] text-white' : 'text-[#14193D] hover:bg-[#FBEAF2]',
                    )
                  }
                >
                  {item.label}
                </NavLink>
              ))}
              <div className="mt-2 flex flex-wrap gap-2 border-t border-border pt-3">
                {user ? (
                  <>
                    <Button asChild size="sm" className="flex-1">
                      <Link to={portalPath} onClick={() => setMobileOpen(false)}>
                        Open Portal
                      </Link>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setMobileOpen(false);
                        void signOut();
                      }}
                    >
                      Sign out
                    </Button>
                  </>
                ) : (
                  <>
                    <Button asChild size="sm" variant="outline" className="flex-1">
                      <Link to="/auth/register" onClick={() => setMobileOpen(false)}>
                        Register
                      </Link>
                    </Button>
                    <Button asChild size="sm" className="flex-1">
                      <Link to="/auth/login" onClick={() => setMobileOpen(false)}>
                        Sign in
                      </Link>
                    </Button>
                  </>
                )}
              </div>
            </div>
          </nav>
        ) : null}
      </header>

      <main id="main-content" className="flex-1">
        <Outlet />
      </main>

      {/* Iconic Midnight Navy + White Card + Oversized Blush Pink Brand Footer (video 00:25–00:26) */}
      <footer className="bg-[#080B24] px-4 py-10 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl space-y-4">
          <div className="grid gap-8 rounded-[24px] bg-white p-8 text-sm text-[#565C80] sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-3">
              <p className="text-sm font-bold text-[#14193D]">MediFlow</p>
              <ul className="space-y-2 text-xs">
                <li>
                  <Link to="/" className="hover:text-[#232A60]">
                    Overview
                  </Link>
                </li>
                <li>
                  <Link to="/apply-doctor" className="hover:text-[#232A60]">
                    Apply as Doctor
                  </Link>
                </li>
                <li>
                  <Link to="/design-system" className="hover:text-[#232A60]">
                    Design System
                  </Link>
                </li>
              </ul>
            </div>
            <div className="space-y-3">
              <p className="text-sm font-bold text-[#14193D]">Portals</p>
              <ul className="space-y-2 text-xs">
                <li>
                  <Link to="/patient" className="hover:text-[#232A60]">
                    Patient Portal
                  </Link>
                </li>
                <li>
                  <Link to="/doctor" className="hover:text-[#232A60]">
                    Doctor Portal
                  </Link>
                </li>
                <li>
                  <Link to="/helpdesk" className="hover:text-[#232A60]">
                    Help Desk Portal
                  </Link>
                </li>
                <li>
                  <Link to="/admin" className="hover:text-[#232A60]">
                    Admin Portal
                  </Link>
                </li>
              </ul>
            </div>
            <div className="space-y-3">
              <p className="text-sm font-bold text-[#14193D]">Access</p>
              <ul className="space-y-2 text-xs">
                <li>
                  <Link to="/auth/login" className="hover:text-[#232A60]">
                    Sign in
                  </Link>
                </li>
                <li>
                  <Link to="/auth/register" className="hover:text-[#232A60]">
                    Patient Registration
                  </Link>
                </li>
                <li>
                  <Link to="/auth/forgot-password" className="hover:text-[#232A60]">
                    Forgot Password
                  </Link>
                </li>
              </ul>
            </div>
            <div className="space-y-3">
              <p className="text-sm font-bold text-[#14193D]">Environment</p>
              <p className="text-xs leading-relaxed">
                Local development build using synthetic data only — not deployed for live patient
                care.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-center rounded-[24px] bg-[#F4C8DB] px-6 py-8 sm:py-12">
            <div className="flex items-center gap-4 sm:gap-6">
              <span
                aria-hidden="true"
                className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white sm:h-20 sm:w-20 sm:rounded-3xl"
              >
                <svg viewBox="0 0 28 28" fill="none" className="h-8 w-8 sm:h-12 sm:w-12">
                  <path
                    d="M7 9.5L12.6 20c.6 1.1 2.2 1.1 2.8 0L21 9.5"
                    stroke="#232A60"
                    strokeWidth="3.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle cx="8.2" cy="19.6" r="2.7" fill="#F4C8DB" />
                  <circle cx="19.8" cy="19.6" r="2.7" fill="#F4C8DB" />
                </svg>
              </span>
              <span className="font-[var(--font-display)] text-4xl font-extrabold tracking-[-0.04em] text-[#232A60] sm:text-7xl lg:text-8xl">
                MediFlow
              </span>
            </div>
          </div>

          <p className="text-center text-[11px] text-white/55">MediFlow — Healthcare, connected.</p>
        </div>
      </footer>
    </div>
  );
}
