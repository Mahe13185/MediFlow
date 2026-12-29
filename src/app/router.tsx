import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import {
  Activity,
  CalendarClock,
  ClipboardList,
  FileText,
  Headphones,
  LayoutDashboard,
  Mail,
  Search,
  Settings,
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
import { ProtectedRoute } from '@/features/auth/protected-route';

const PublicHomePage = lazy(() =>
  import('@/features/public/public-home-page').then((m) => ({ default: m.PublicHomePage })),
);
const DesignSystemPage = lazy(() =>
  import('@/features/public/design-system-page').then((m) => ({ default: m.DesignSystemPage })),
);
const LoginPage = lazy(() =>
  import('@/features/auth/login-page').then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('@/features/auth/register-page').then((m) => ({ default: m.RegisterPage })),
);
const ForgotPasswordPage = lazy(() =>
  import('@/features/auth/forgot-password-page').then((m) => ({
    default: m.ForgotPasswordPage,
  })),
);
const ResetPasswordPage = lazy(() =>
  import('@/features/auth/reset-password-page').then((m) => ({
    default: m.ResetPasswordPage,
  })),
);
const AuthCallbackPage = lazy(() =>
  import('@/features/auth/auth-callback-page').then((m) => ({ default: m.AuthCallbackPage })),
);
const PatientOverviewPage = lazy(() =>
  import('@/features/patients/patient-overview-page').then((m) => ({
    default: m.PatientOverviewPage,
  })),
);
const PatientProfilePage = lazy(() =>
  import('@/features/patients/patient-profile-page').then((m) => ({
    default: m.PatientProfilePage,
  })),
);
const DoctorOverviewPage = lazy(() =>
  import('@/features/doctors/doctor-overview-page').then((m) => ({
    default: m.DoctorOverviewPage,
  })),
);
const DoctorApplicationPage = lazy(() =>
  import('@/features/doctors/doctor-application-page').then((m) => ({
    default: m.DoctorApplicationPage,
  })),
);
const AdminDoctorApplicationsPage = lazy(() =>
  import('@/features/doctors/admin-doctor-applications-page').then((m) => ({
    default: m.AdminDoctorApplicationsPage,
  })),
);
const DoctorProfilePage = lazy(() =>
  import('@/features/doctors/doctor-profile-page').then((m) => ({
    default: m.DoctorProfilePage,
  })),
);
const DoctorSchedulePage = lazy(() =>
  import('@/features/doctors/doctor-schedule-page').then((m) => ({
    default: m.DoctorSchedulePage,
  })),
);
const AdminDoctorOperationsPage = lazy(() =>
  import('@/features/doctors/admin-doctor-operations-page').then((m) => ({
    default: m.AdminDoctorOperationsPage,
  })),
);
const PatientAppointmentsPage = lazy(() =>
  import('@/features/appointments/patient-appointments-page').then((m) => ({
    default: m.PatientAppointmentsPage,
  })),
);
const DoctorAppointmentsPage = lazy(() =>
  import('@/features/appointments/doctor-appointments-page').then((m) => ({
    default: m.DoctorAppointmentsPage,
  })),
);
const StaffAppointmentsPage = lazy(() =>
  import('@/features/appointments/staff-appointments-page').then((m) => ({
    default: m.StaffAppointmentsPage,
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
const AdminNotificationsPage = lazy(() =>
  import('@/features/admin/admin-notifications-page').then((m) => ({
    default: m.AdminNotificationsPage,
  })),
);
const AdminAuditLogsPage = lazy(() =>
  import('@/features/admin/admin-audit-logs-page').then((m) => ({
    default: m.AdminAuditLogsPage,
  })),
);
const AdminSettingsPage = lazy(() =>
  import('@/features/admin/admin-settings-page').then((m) => ({
    default: m.AdminSettingsPage,
  })),
);
const StaffPatientsPage = lazy(() =>
  import('@/features/helpdesk/staff-patients-page').then((m) => ({
    default: m.StaffPatientsPage,
  })),
);
const PatientDocumentsPage = lazy(() =>
  import('@/features/documents/patient-documents-page').then((m) => ({
    default: m.PatientDocumentsPage,
  })),
);
const DoctorDocumentsPage = lazy(() =>
  import('@/features/documents/doctor-documents-page').then((m) => ({
    default: m.DoctorDocumentsPage,
  })),
);
const StaffDocumentsPage = lazy(() =>
  import('@/features/documents/staff-documents-page').then((m) => ({
    default: m.StaffDocumentsPage,
  })),
);
const IdentityReviewPage = lazy(() =>
  import('@/features/identity-review/identity-review-page').then((m) => ({
    default: m.IdentityReviewPage,
  })),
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
  },
  {
    label: 'Documents',
    to: '/patient/documents',
    icon: <FileText className="h-4 w-4" />,
  },
  {
    label: 'Profile',
    to: '/patient/profile',
    icon: <UserCircle className="h-4 w-4" />,
  },
];

const doctorNav: PortalNavItem[] = [
  { label: 'Overview', to: '/doctor', end: true, icon: <LayoutDashboard className="h-4 w-4" /> },
  {
    label: 'Schedule & Leave',
    to: '/doctor/schedule',
    icon: <CalendarClock className="h-4 w-4" />,
  },
  {
    label: 'Profile & Credentials',
    to: '/doctor/profile',
    icon: <UserCircle className="h-4 w-4" />,
  },
  {
    label: 'Consultations',
    to: '/doctor/appointments',
    icon: <Stethoscope className="h-4 w-4" />,
  },
  {
    label: 'Patient Documents',
    to: '/doctor/documents',
    icon: <FileText className="h-4 w-4" />,
  },
];

const helpDeskNav: PortalNavItem[] = [
  { label: 'Overview', to: '/helpdesk', end: true, icon: <LayoutDashboard className="h-4 w-4" /> },
  {
    label: 'Appointments',
    to: '/helpdesk/appointments',
    icon: <CalendarClock className="h-4 w-4" />,
  },
  {
    label: 'Identity Requests',
    to: '/helpdesk/identity-requests',
    icon: <ShieldCheck className="h-4 w-4" />,
  },
  {
    label: 'Documents',
    to: '/helpdesk/documents',
    icon: <FileText className="h-4 w-4" />,
  },
  {
    label: 'Patient Lookup',
    to: '/helpdesk/lookup',
    icon: <Search className="h-4 w-4" />,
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
    label: 'Identity Requests',
    to: '/admin/identity-requests',
    icon: <ShieldCheck className="h-4 w-4" />,
  },
  {
    label: 'Doctors & Onboarding',
    to: '/admin/doctors',
    icon: <Stethoscope className="h-4 w-4" />,
  },
  {
    label: 'Doctor Operations',
    to: '/admin/doctor-operations',
    icon: <CalendarClock className="h-4 w-4" />,
  },
  { label: 'Patients', to: '/admin/patients', icon: <Users className="h-4 w-4" /> },
  {
    label: 'Appointments',
    to: '/admin/appointments',
    icon: <ClipboardList className="h-4 w-4" />,
  },
  {
    label: 'Notifications',
    to: '/admin/notifications',
    icon: <Activity className="h-4 w-4" />,
  },
  {
    label: 'Audit Logs',
    to: '/admin/audit-logs',
    icon: <ShieldCheck className="h-4 w-4" />,
  },
  {
    label: 'Documents',
    to: '/admin/documents',
    icon: <FileText className="h-4 w-4" />,
  },
  {
    label: 'Settings',
    to: '/admin/settings',
    icon: <Settings className="h-4 w-4" />,
  },
];

export const router = createBrowserRouter([
  {
    element: <PublicLayout />,
    errorElement: <RouteErrorFallback />,
    children: [
      { path: '/', element: withSuspense(<PublicHomePage />) },
      { path: '/design-system', element: withSuspense(<DesignSystemPage />) },
      { path: '/apply-doctor', element: withSuspense(<DoctorApplicationPage />) },
      { path: '/auth', element: <Navigate to="/auth/login" replace /> },
      { path: '/auth/login', element: withSuspense(<LoginPage />) },
      { path: '/auth/register', element: withSuspense(<RegisterPage />) },
      { path: '/auth/forgot-password', element: withSuspense(<ForgotPasswordPage />) },
      { path: '/auth/reset-password', element: withSuspense(<ResetPasswordPage />) },
      { path: '/auth/callback', element: withSuspense(<AuthCallbackPage />) },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: '/patient',
    errorElement: <RouteErrorFallback />,
    element: (
      <ProtectedRoute allowedRoles={['patient']}>
        <PortalLayout
          portalName="Patient Portal"
          portalDescription="Self-service appointments, history, profile, and permitted documents."
          navItems={patientNav}
        />
      </ProtectedRoute>
    ),
    children: [
      { index: true, element: withSuspense(<PatientOverviewPage />) },
      { path: 'appointments', element: withSuspense(<PatientAppointmentsPage />) },
      { path: 'documents', element: withSuspense(<PatientDocumentsPage />) },
      { path: 'profile', element: withSuspense(<PatientProfilePage />) },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: '/doctor',
    errorElement: <RouteErrorFallback />,
    element: (
      <ProtectedRoute allowedRoles={['doctor']}>
        <PortalLayout
          portalName="Doctor Portal"
          portalDescription="Schedules, availability, appointments, and assigned patient care."
          navItems={doctorNav}
        />
      </ProtectedRoute>
    ),
    children: [
      { index: true, element: withSuspense(<DoctorOverviewPage />) },
      { path: 'appointments', element: withSuspense(<DoctorAppointmentsPage />) },
      { path: 'documents', element: withSuspense(<DoctorDocumentsPage />) },
      { path: 'profile', element: withSuspense(<DoctorProfilePage />) },
      { path: 'schedule', element: withSuspense(<DoctorSchedulePage />) },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: '/helpdesk',
    errorElement: <RouteErrorFallback />,
    element: (
      <ProtectedRoute allowedRoles={['receptionist']}>
        <PortalLayout
          portalName="Help Desk Portal"
          portalDescription="Patient lookup, assisted scheduling, and appointment assistance."
          navItems={helpDeskNav}
        />
      </ProtectedRoute>
    ),
    children: [
      { index: true, element: withSuspense(<HelpDeskOverviewPage />) },
      {
        path: 'appointments',
        element: withSuspense(<StaffAppointmentsPage portalLabel="Help Desk Portal" />),
      },
      {
        path: 'lookup',
        element: withSuspense(<StaffPatientsPage portalLabel="Help Desk Portal" />),
      },
      {
        path: 'documents',
        element: withSuspense(
          <StaffDocumentsPage portalLabel="Help Desk Portal" mode="helpdesk" />,
        ),
      },
      {
        path: 'identity-requests',
        element: withSuspense(<IdentityReviewPage portalLabel="Help Desk Portal" />),
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: '/admin',
    errorElement: <RouteErrorFallback />,
    element: (
      <ProtectedRoute allowedRoles={['admin']}>
        <PortalLayout
          portalName="Admin Portal"
          portalDescription="Doctor onboarding, deactivation handling, staff oversight, and audit logs."
          navItems={adminNav}
        />
      </ProtectedRoute>
    ),
    children: [
      { index: true, element: withSuspense(<AdminOverviewPage />) },
      { path: 'doctors', element: withSuspense(<AdminDoctorApplicationsPage />) },
      { path: 'doctor-operations', element: withSuspense(<AdminDoctorOperationsPage />) },
      {
        path: 'appointments',
        element: withSuspense(<StaffAppointmentsPage portalLabel="Admin Portal" />),
      },
      {
        path: 'patients',
        element: withSuspense(<StaffPatientsPage portalLabel="Admin Portal" />),
      },
      {
        path: 'notifications',
        element: withSuspense(<AdminNotificationsPage />),
      },
      {
        path: 'audit-logs',
        element: withSuspense(<AdminAuditLogsPage />),
      },
      {
        path: 'documents',
        element: withSuspense(<StaffDocumentsPage portalLabel="Admin Portal" mode="admin" />),
      },
      {
        path: 'settings',
        element: withSuspense(<AdminSettingsPage />),
      },
      {
        path: 'identity-requests',
        element: withSuspense(<IdentityReviewPage portalLabel="Admin Portal" />),
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
