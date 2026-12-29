import { fireEvent, render, screen } from '@testing-library/react';
import { CalendarClock, LayoutDashboard } from 'lucide-react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { PortalLayout, type PortalNavItem } from '@/app/layouts/portal-layout';

vi.mock('@/features/auth/use-auth', () => ({
  useAuth: () => ({
    account: {
      full_name: 'Test Patient',
      role: 'patient',
    },
    signOut: vi.fn(),
  }),
}));

const NAV_ITEMS: PortalNavItem[] = [
  { label: 'Overview', to: '/patient', end: true, icon: <LayoutDashboard className="h-4 w-4" /> },
  {
    label: 'Documents',
    to: '/patient/documents',
    icon: <CalendarClock className="h-4 w-4" />,
    planned: true,
  },
];

describe('PortalLayout accessibility & mobile drawer', () => {
  it('renders skip link, labels planned items, opens mobile drawer and restores focus on Escape', () => {
    render(
      <MemoryRouter initialEntries={['/patient']}>
        <Routes>
          <Route
            path="/patient"
            element={
              <PortalLayout
                portalName="Patient Portal"
                portalDescription="Test description"
                navItems={NAV_ITEMS}
              />
            }
          >
            <Route index element={<div>Overview body</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText('Skip to main content')).toBeInTheDocument();
    expect(screen.getByLabelText('Documents (coming soon)')).toBeInTheDocument();

    const openBtn = screen.getByRole('button', { name: 'Open portal menu' });
    openBtn.focus();
    fireEvent.click(openBtn);

    expect(screen.getByRole('dialog', { name: 'Patient Portal navigation menu' })).toBeVisible();
    expect(document.body.style.overflow).toBe('hidden');

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(
      screen.queryByRole('dialog', { name: 'Patient Portal navigation menu' }),
    ).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe('');
    expect(openBtn).toHaveFocus();
  });
});
