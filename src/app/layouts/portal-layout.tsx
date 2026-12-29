import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { ArrowLeft, LogOut, Menu, X } from 'lucide-react';
import { FloatingBackground } from '@/components/motion/floating-background';
import { PageTransition } from '@/components/motion/page-transition';
import { ScrollProgressBar } from '@/components/motion/scroll-progress-bar';
import { BrandLogo } from '@/components/shared/brand-logo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { getRoleDisplayName } from '@/features/auth/auth-types';
import { useAuth } from '@/features/auth/use-auth';
import { cn } from '@/lib/utils';

export interface PortalNavItem {
  label: string;
  to: string;
  icon: React.ReactNode;
  end?: boolean;
  planned?: boolean;
}

interface PortalLayoutProps {
  portalName: string;
  portalDescription: string;
  navItems: PortalNavItem[];
}

export function PortalLayout({ portalName, portalDescription, navItems }: PortalLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { account, signOut } = useAuth();
  const location = useLocation();
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!sidebarOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const drawerEl = drawerRef.current;
    const triggerEl = menuButtonRef.current;
    const focusables = () =>
      drawerEl
        ? Array.from(
            drawerEl.querySelectorAll<HTMLElement>(
              'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ),
          )
        : [];

    // Move initial focus inside drawer for keyboard/screen-reader users
    const first = focusables()[0];
    first?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setSidebarOpen(false);
        return;
      }
      if (event.key === 'Tab') {
        const items = focusables();
        if (items.length === 0) return;
        const firstEl = items[0]!;
        const lastEl = items[items.length - 1]!;
        if (event.shiftKey && document.activeElement === firstEl) {
          event.preventDefault();
          lastEl.focus();
        } else if (!event.shiftKey && document.activeElement === lastEl) {
          event.preventDefault();
          firstEl.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      // Restore focus to menu toggle when drawer closes
      triggerEl?.focus();
    };
  }, [sidebarOpen]);

  const renderNav = (onNavigate?: () => void) => (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between border-b border-border px-5">
        <Link
          to="/"
          onClick={onNavigate}
          aria-label="MediFlow home"
          className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <BrandLogo size="sm" />
        </Link>
        {onNavigate ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-label="Close portal menu"
            onClick={onNavigate}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </Button>
        ) : null}
      </div>

      <div className="relative overflow-hidden border-b border-border/60 bg-gradient-to-br from-[#073b3a] to-[#087e75] px-5 py-4 text-white">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-6 -top-8 h-24 w-24 rounded-full bg-[#58e6d0]/20 blur-2xl"
        />
        <p className="relative text-[11px] font-semibold uppercase tracking-widest text-[#58e6d0]">
          {portalName}
        </p>
        <p className="relative mt-1 text-xs leading-relaxed text-white/85">{portalDescription}</p>
      </div>

      <nav aria-label={`${portalName} navigation`} className="flex-1 space-y-1 overflow-y-auto p-3">
        {navItems.map((item) =>
          item.planned ? (
            <div
              key={item.label}
              aria-disabled="true"
              aria-label={`${item.label} (coming soon)`}
              className="flex cursor-not-allowed items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground/80"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                {item.icon}
                <span className="truncate">{item.label}</span>
              </span>
              <Badge variant="muted" className="shrink-0 px-2 py-0 text-[10px]">
                Soon
              </Badge>
            </div>
          ) : (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  'group flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
                  isActive
                    ? 'bg-gradient-to-r from-[#e5f8f3] to-[#f0fbf8] text-[#073b3a] shadow-[inset_3px_0_0_0_#087e75,0_2px_8px_-4px_rgba(7,59,58,0.18)]'
                    : 'text-foreground hover:translate-x-0.5 hover:bg-secondary/65 hover:text-primary',
                )
              }
            >
              {item.icon}
              <span className="truncate">{item.label}</span>
            </NavLink>
          ),
        )}
      </nav>

      <div className="border-t border-border p-3">
        <Button asChild variant="ghost" size="sm" className="w-full justify-start">
          <Link to="/" onClick={onNavigate}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            All portals
          </Link>
        </Button>
      </div>
    </div>
  );

  return (
    <div className="relative flex min-h-screen bg-background text-foreground">
      <ScrollProgressBar />
      <FloatingBackground variant="portal" />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to main content
      </a>

      <aside className="hidden w-64 shrink-0 border-r border-border bg-card lg:block">
        <div className="sticky top-0 h-screen">{renderNav()}</div>
      </aside>

      {sidebarOpen ? (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={`${portalName} navigation menu`}
        >
          <div
            className="fixed inset-0 bg-[#00312f]/40 backdrop-blur-[2px]"
            aria-hidden="true"
            onClick={() => setSidebarOpen(false)}
          />
          <aside
            ref={drawerRef}
            className="relative z-10 h-full w-72 max-w-[85vw] bg-card shadow-[var(--shadow-card)]"
          >
            {renderNav(() => setSidebarOpen(false))}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-border bg-card/95 px-4 backdrop-blur sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              ref={menuButtonRef}
              type="button"
              variant="ghost"
              size="icon"
              className="shrink-0 lg:hidden"
              aria-label="Open portal menu"
              aria-expanded={sidebarOpen}
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </Button>
            <span className="truncate text-sm font-semibold text-primary">{portalName}</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {account ? (
              <>
                <span className="hidden max-w-[180px] truncate text-xs text-muted-foreground sm:inline">
                  {account.full_name}
                </span>
                <Badge variant="mint">{getRoleDisplayName(account.role)}</Badge>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label="Sign out"
                  onClick={() => void signOut()}
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Sign out</span>
                </Button>
              </>
            ) : (
              <Badge variant="mint">Unauthenticated</Badge>
            )}
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl flex-1 overflow-x-hidden px-4 py-6 focus:outline-none sm:px-6 sm:py-8 lg:px-8"
        >
          <PageTransition routeKey={location.pathname}>
            <Outlet />
          </PageTransition>
        </main>
      </div>
    </div>
  );
}
