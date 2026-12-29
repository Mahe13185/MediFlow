import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter } from 'react-router-dom';
import {
  Activity,
  CalendarClock,
  ClipboardList,
  FileText,
  Headphones,
  LayoutDashboard,
  Mail,
  Search,
  ShieldCheck,
  Stethoscope,
  UserCircle,
  Users,
} from 'lucide-react';
import { NotFoundPage } from '@/app/components/not-found-page';
import { RouteErrorFallback } from '@/app/components/route-error-fallback';
import { RouteFallback } from '@/app/components/route-fallback';
import { PortalLayout, type PortalNavItem } from '@/app/layouts/portal-layout';
import { PublicLayout } from '@/app/layouts/public-layout';

const PublicHomePage = lazy(() =>
  import('@/features/public/public-home-page').then((m) => ({ default: m.PublicHomePage })),
);
const DesignSystemPage = lazy(() =>
  import('@/features/public/design-system-page').then((m) => ({ default: m.DesignSystemPage })),
);
const AuthPlaceholderPage = lazy(() =>
  import('@/features/auth/auth-placeholder-page').then((m) => ({
    default: m.AuthPlaceholderPage,
  })),
);
const PatientOverviewPage = lazy(() =>
  import('@/features/patients/patient-overview-page').then((m) => ({
    default: m.PatientOverviewPage,
  })),
);
const DoctorOverviewPage = lazy(() =>
  import('@/features/doctors/doctor-overview-page').then((m) => ({
    default: m.DoctorOverviewPage,
  })),
);
const HelpDeskOverviewPage = lazy(() =>
  import('@/features/helpdesk/helpdesk-overview-page').then((m) => ({
    default: m.HelpDeskOverviewPage,
  })),
);
const AdminOverviewPage = lazy(() =>
  import('@/features/admin/admin-overview-page').then((m) => ({ default: m.AdminOverviewPage })),
);

function withSuspense(node: ReactNode) {
  return <Suspense fallback={<RouteFallback />}>{node}</Suspense>;
}

const patientNav: PortalNavItem[] = [
  { label: 'Overview', to: '/patient', end: true, icon: <LayoutDashboard className="h-4 w-4" /> },
  {
    label: 'Appointments',
    to: '/patient/appointments',
    icon: <CalendarClock className="h-4 w-4" />,
    planned: true,
  },
  {
    label: 'Documents',
    to: '/patient/documents',
    icon: <FileText className="h-4 w-4" />,
    planned: true,
  },
  {
    label: 'Profile',
    to: '/patient/profile',
    icon: <UserCircle className="h-4 w-4" />,
    planned: true,
  },
];

const doctorNav: PortalNavItem[] = [
  { label: 'Overview', to: '/doctor', end: true, icon: <LayoutDashboard className="h-4 w-4" /> },
  {
    label: 'Schedule',
    to: '/doctor/schedule',
    icon: <CalendarClock className="h-4 w-4" />,
    planned: true,
  },
  {
    label: 'Consultations',
    to: '/doctor/appointments',
    icon: <Stethoscope className="h-4 w-4" />,
    planned: true,
  },
  {
    label: 'Patient Documents',
    to: '/doctor/documents',
    icon: <FileText className="h-4 w-4" />,
    planned: true,
  },
];

const helpDeskNav: PortalNavItem[] = [
  { label: 'Overview', to: '/helpdesk', end: true, icon: <LayoutDashboard className="h-4 w-4" /> },
  {
    label: 'Patient Lookup',
    to: '/helpdesk/lookup',
    icon: <Search className="h-4 w-4" />,
    planned: true,
  },
  {
    label: 'Tickets',
    to: '/helpdesk/tickets',
    icon: <Headphones className="h-4 w-4" />,
    planned: true,
  },
  {
    label: 'Email Outreach',
    to: '/helpdesk/email',
    icon: <Mail className="h-4 w-4" />,
    planned: true,
  },
];

const adminNav: PortalNavItem[] = [
  { label: 'Overview', to: '/admin', end: true, icon: <LayoutDashboard className="h-4 w-4" /> },
  {
    label: 'Doctors & Onboarding',
    to: '/admin/doctors',
    icon: <Stethoscope className="h-4 w-4" />,
    planned: true,
  },
  { label: 'Patients', to: '/admin/patients', icon: <Users className="h-4 w-4" />, planned: true },
  {
    label: 'Appointments',
    to: '/admin/appointments',
    icon: <ClipboardList className="h-4 w-4" />,
    planned: true,
  },
  {
    label: 'Notifications',
    to: '/admin/notifications',
    icon: <Activity className="h-4 w-4" />,
    planned: true,
  },
  {
    label: 'Audit Logs',
    to: '/admin/audit-logs',
    icon: <ShieldCheck className="h-4 w-4" />,
    planned: true,
  },
];

export const router = createBrowserRouter([
  {
    element: <PublicLayout />,
    errorElement: <RouteErrorFallback />,
    children: [
      { path: '/', element: withSuspense(<PublicHomePage />) },
      { path: '/design-system', element: withSuspense(<DesignSystemPage />) },
      { path: '/auth', element: withSuspense(<AuthPlaceholderPage />) },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: '/patient',
    errorElement: <RouteErrorFallback />,
    element: (
      <PortalLayout
        portalName="Patient Portal"
        portalDescription="Self-service appointments, history, profile, and permitted documents."
        navItems={patientNav}
      />
    ),
    children: [
      { index: true, element: withSuspense(<PatientOverviewPage />) },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: '/doctor',
    errorElement: <RouteErrorFallback />,
    element: (
      <PortalLayout
        portalName="Doctor Portal"
        portalDescription="Schedules, availability, appointments, and assigned patient care."
        navItems={doctorNav}
      />
    ),
    children: [
      { index: true, element: withSuspense(<DoctorOverviewPage />) },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: '/helpdesk',
    errorElement: <RouteErrorFallback />,
    element: (
      <PortalLayout
        portalName="Help Desk Portal"
        portalDescription="Patient lookup, assisted scheduling, support tickets, and outreach."
        navItems={helpDeskNav}
      />
    ),
    children: [
      { index: true, element: withSuspense(<HelpDeskOverviewPage />) },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: '/admin',
    errorElement: <RouteErrorFallback />,
    element: (
      <PortalLayout
        portalName="Admin Portal"
        portalDescription="Doctor onboarding, deactivation handling, staff oversight, and audit logs."
        navItems={adminNav}
      />
    ),
    children: [
      { index: true, element: withSuspense(<AdminOverviewPage />) },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
