import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { LoadingSpinner } from '../components/ui/primitives';
import { useAuthStore } from '../stores/auth-store';

export function ProtectedRoute() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isInitialized = useAuthStore((s) => s.isInitialized);
  const location = useLocation();

  if (!isInitialized) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-bg">
        <LoadingSpinner label="Verifying your session…" />
      </main>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  return <Outlet />;
}

export function PublicOnlyRoute() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isInitialized = useAuthStore((s) => s.isInitialized);
  const needsOnboarding = useAuthStore((s) => s.needsOnboarding);

  if (!isInitialized) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-bg">
        <LoadingSpinner label="Preparing workspace…" />
      </main>
    );
  }

  if (isAuthenticated) {
    return <Navigate to={needsOnboarding ? '/onboarding' : '/'} replace />;
  }

  return <Outlet />;
}
