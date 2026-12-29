import { RouterProvider } from 'react-router-dom';
import { ErrorBoundary } from '@/app/components/error-boundary';
import { router } from '@/app/router';
import { SplashIntro } from '@/components/motion/splash-intro';
import { AuthProvider } from '@/features/auth/auth-provider';

export function App() {
  return (
    <ErrorBoundary>
      <SplashIntro />
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </ErrorBoundary>
  );
}
