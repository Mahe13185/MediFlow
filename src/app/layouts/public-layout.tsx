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
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <ScrollProgressBar />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-40 border-b border-border/80 bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/85">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link to="/" className="focus-visible:outline-none" aria-label="MediFlow home">
            <BrandLogo size="md" />
          </Link>

          <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
            {PUBLIC_NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  cn(
                    'rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-secondary text-primary'
                      : 'text-muted-foreground hover:bg-secondary/60 hover:text-primary',
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="hidden items-center gap-2 md:flex">
            {user && account ? (
              <>
                <Button asChild variant="secondary" size="sm">
                  <Link to={portalPath}>Open portal</Link>
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => void signOut()}>
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Sign out
                </Button>
              </>
            ) : (
              <>
                <Button asChild variant="ghost" size="sm">
                  <Link to="/auth/register">Register</Link>
                </Button>
                <Button asChild size="sm">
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
            className="border-t border-border bg-card px-4 py-3 md:hidden"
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
                      'rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                      isActive
                        ? 'bg-secondary text-primary'
                        : 'text-foreground hover:bg-secondary/60',
                    )
                  }
                >
                  {item.label}
                </NavLink>
              ))}
              <div className="mt-2 flex flex-col gap-2 border-t border-border pt-3">
                {user && account ? (
                  <>
                    <Button asChild variant="secondary" className="w-full" size="sm">
                      <Link to={portalPath} onClick={() => setMobileOpen(false)}>
                        Open portal
                      </Link>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      size="sm"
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
                    <Button asChild variant="outline" className="w-full" size="sm">
                      <Link to="/auth/register" onClick={() => setMobileOpen(false)}>
                        Create patient account
                      </Link>
                    </Button>
                    <Button asChild className="w-full" size="sm">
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

      <footer className="border-t border-border bg-card">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <BrandLogo size="sm" />
            <span className="hidden text-border sm:inline" aria-hidden="true">
              |
            </span>
            <span>Healthcare, connected.</span>
          </div>
          <p className="text-xs">
            Local development build using synthetic data only — not deployed for live patient care.
          </p>
        </div>
      </footer>
    </div>
  );
}
