import { Suspense, lazy } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from './components/layout/ErrorBoundary';
import { NetworkStatusBanner } from './components/layout/NetworkStatusBanner';
import { ToastContainer } from './components/ui/overlays';
import { LoadingSpinner } from './components/ui/primitives';
import { AppLayout, PublicLayout } from './layouts/AppLayouts';
import { queryClient } from './lib/query-client';
import { NotFoundPage } from './pages/PlaceholderPage';
import { ProtectedRoute, PublicOnlyRoute } from './router/guards';

const LoginPage = lazy(() =>
  import('./pages/AuthPages').then((mod) => ({ default: mod.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('./pages/AuthPages').then((mod) => ({ default: mod.RegisterPage })),
);
const OnboardingPage = lazy(() =>
  import('./pages/OnboardingPage').then((mod) => ({ default: mod.OnboardingPage })),
);
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((mod) => ({ default: mod.ProfilePage })),
);
const HomePage = lazy(() => import('./pages/HomePage').then((mod) => ({ default: mod.HomePage })));
const DiscoverPage = lazy(() =>
  import('./pages/DiscoverPage').then((mod) => ({ default: mod.DiscoverPage })),
);
const RestaurantsPage = lazy(() =>
  import('./pages/RestaurantsPage').then((mod) => ({ default: mod.RestaurantsPage })),
);
const RestaurantDetailPage = lazy(() =>
  import('./pages/RestaurantDetailPage').then((mod) => ({ default: mod.RestaurantDetailPage })),
);
const DishDetailPage = lazy(() =>
  import('./pages/DishDetailPage').then((mod) => ({ default: mod.DishDetailPage })),
);
const CartPage = lazy(() => import('./pages/CartPage').then((mod) => ({ default: mod.CartPage })));
const CheckoutPage = lazy(() =>
  import('./pages/CheckoutPage').then((mod) => ({ default: mod.CheckoutPage })),
);
const OrdersPage = lazy(() =>
  import('./pages/OrdersPage').then((mod) => ({ default: mod.OrdersPage })),
);
const OrderDetailPage = lazy(() =>
  import('./pages/OrderDetailPage').then((mod) => ({ default: mod.OrderDetailPage })),
);
const GeniePage = lazy(() =>
  import('./pages/GeniePage').then((mod) => ({ default: mod.GeniePage })),
);
const GroupsPage = lazy(() =>
  import('./pages/GroupsPage').then((mod) => ({ default: mod.GroupsPage })),
);
const GroupDetailPage = lazy(() =>
  import('./pages/GroupDetailPage').then((mod) => ({ default: mod.GroupDetailPage })),
);
const AnalyticsPage = lazy(() =>
  import('./pages/AnalyticsPage').then((mod) => ({ default: mod.AnalyticsPage })),
);
const NotificationsPage = lazy(() =>
  import('./pages/NotificationsPage').then((mod) => ({ default: mod.NotificationsPage })),
);
const FavouritesPage = lazy(() =>
  import('./pages/FavouritesPage').then((mod) => ({ default: mod.FavouritesPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((mod) => ({ default: mod.SettingsPage })),
);

export function AppRoutes() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[50vh] items-center justify-center">
          <LoadingSpinner label="Loading page…" />
        </div>
      }
    >
      <Routes>
        <Route element={<PublicOnlyRoute />}>
          <Route element={<PublicLayout />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
          </Route>
        </Route>

        <Route element={<ProtectedRoute />}>
          <Route path="/onboarding" element={<OnboardingPage />} />
          <Route element={<AppLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/discover" element={<DiscoverPage />} />
            <Route path="/restaurants" element={<RestaurantsPage />} />
            <Route path="/restaurants/:restaurantId" element={<RestaurantDetailPage />} />
            <Route path="/dishes/:dishId" element={<DishDetailPage />} />
            <Route path="/genie" element={<GeniePage />} />
            <Route path="/groups" element={<GroupsPage />} />
            <Route path="/groups/:groupId" element={<GroupDetailPage />} />
            <Route path="/analytics" element={<AnalyticsPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/favourites" element={<FavouritesPage />} />
            <Route path="/cart" element={<CartPage />} />
            <Route path="/checkout" element={<CheckoutPage />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/orders/:orderId" element={<OrderDetailPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ErrorBoundary>
        <BrowserRouter>
          <AppRoutes />
          <NetworkStatusBanner />
          <ToastContainer />
        </BrowserRouter>
      </ErrorBoundary>
    </QueryClientProvider>
  );
}
