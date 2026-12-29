import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { NotFoundPage } from '@/app/components/not-found-page';
import { PortalLayout } from '@/app/layouts/portal-layout';
import { PublicLayout } from '@/app/layouts/public-layout';
import { AuthProvider } from '@/features/auth/auth-provider';
import { PublicHomePage } from '@/features/public/public-home-page';

describe('Routing foundations', () => {
  it('renders MediFlow identity and portal foundation cards', () => {
    const testRouter = createMemoryRouter(
      [
        {
          element: <PublicLayout />,
          children: [{ path: '/', element: <PublicHomePage /> }],
        },
      ],
      { initialEntries: ['/'] },
    );

    render(
      <AuthProvider>
        <RouterProvider router={testRouter} />
      </AuthProvider>,
    );

    expect(screen.getByRole('heading', { name: /healthcare/i })).toBeInTheDocument();
    expect(screen.getAllByText('Patient Portal').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Doctor Portal').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Help Desk').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Admin Console').length).toBeGreaterThan(0);
  });

  it('renders in-portal 404 for unknown nested portal routes', () => {
    const testRouter = createMemoryRouter(
      [
        {
          path: '/patient',
          element: (
            <PortalLayout
              portalName="Patient Portal"
              portalDescription="Test shell"
              navItems={[]}
            />
          ),
          children: [{ path: '*', element: <NotFoundPage /> }],
        },
      ],
      { initialEntries: ['/patient/unknown-section'] },
    );

    render(
      <AuthProvider>
        <RouterProvider router={testRouter} />
      </AuthProvider>,
    );

    expect(screen.getByRole('heading', { name: /page not found/i })).toBeInTheDocument();
    expect(screen.getAllByText('Patient Portal').length).toBeGreaterThan(0);
  });
});
