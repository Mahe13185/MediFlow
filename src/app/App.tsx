import { RouterProvider } from 'react-router-dom';
import { ErrorBoundary } from '@/app/components/error-boundary';
import { router } from '@/app/router';
import { AuthProvider } from '@/features/auth/auth-provider';

export function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </ErrorBoundary>
  );
}
