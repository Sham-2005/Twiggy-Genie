import { Outlet } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import { CartConflictModal } from '../components/domain/CartConflictModal';
import {
  AppSidebar,
  BrandLogo,
  MobileNavigation,
  TopNavbar,
} from '../components/layout/navigation';

export function PublicLayout() {
  return (
    <div className="min-h-screen bg-bg text-ink">
      <div className="mx-auto grid min-h-screen max-w-7xl grid-cols-1 lg:grid-cols-2">
        <section className="hidden flex-col justify-between bg-primary p-12 text-white lg:flex">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-secondary text-primary">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="font-display text-lg font-bold tracking-tight">Twiggy Genie X</p>
              <p className="text-xs text-white/70">Intelligent Food Ordering</p>
            </div>
          </div>

          <div className="max-w-md space-y-4">
            <h1 className="font-display text-4xl font-bold leading-tight tracking-tight">
              Smart dining tailored to your taste, diet & allergies.
            </h1>
            <p className="text-sm leading-relaxed text-white/80">
              Discover verified menus from 120 restaurants and 3,000 dishes with explicit
              order-confirmation safety, personalized recommendations, and AI Genie assistance.
            </p>
          </div>

          <p className="text-xs text-white/60">
            Powered by Supabase PostgreSQL, Remote MCP & Hybrid AI Safety Guardrails.
          </p>
        </section>

        <main className="flex flex-col justify-center px-6 py-12 sm:px-12">
          <div className="mx-auto w-full max-w-md">
            <div className="mb-8 lg:hidden">
              <BrandLogo />
            </div>
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}

export function AppLayout() {
  return (
    <div className="flex min-h-screen bg-bg text-ink">
      <AppSidebar />
      <MobileNavigation />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopNavbar />
        <main
          id="main-content"
          className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 lg:px-8 lg:py-8"
        >
          <Outlet />
        </main>
      </div>
      <CartConflictModal />
    </div>
  );
}
