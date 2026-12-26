import {
  BarChart3,
  Bell,
  Compass,
  Heart,
  Home,
  LogOut,
  Menu,
  PackageCheck,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShoppingBag,
  Sparkles,
  Store,
  User,
  Users,
} from 'lucide-react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { cn } from '../../lib/cn';
import { useCartQuery } from '../../lib/use-cart';
import { useAuthStore } from '../../stores/auth-store';
import { useCartStore } from '../../stores/cart-store';
import { useUiStore } from '../../stores/ui-store';
import { Drawer, Dropdown } from '../ui/overlays';
import { Avatar, Badge } from '../ui/primitives';
import { NotificationBell } from './NotificationBell';

export const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/discover', label: 'Discover', icon: Compass },
  { to: '/restaurants', label: 'Restaurants', icon: Store },
  { to: '/genie', label: 'AI Genie', icon: Sparkles, highlight: true },
  { to: '/groups', label: 'Groups', icon: Users },
  { to: '/cart', label: 'Cart', icon: ShoppingBag, isCart: true },
  { to: '/favourites', label: 'Favourites', icon: Heart },
  { to: '/orders', label: 'My Orders', icon: PackageCheck },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/profile', label: 'Profile', icon: User },
  { to: '/settings', label: 'Settings', icon: Settings },
] as const;

export function BrandLogo({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/" className="inline-flex items-center gap-2.5 focus-visible:rounded-lg">
      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-secondary shadow-sm">
        <Sparkles className="h-5 w-5" aria-hidden="true" />
      </div>
      {!compact ? (
        <div className="flex flex-col leading-tight">
          <span className="font-display text-sm font-bold tracking-tight text-ink">
            Twiggy Genie X
          </span>
          <span className="text-[11px] font-medium text-ink-subtle">AI Food Commerce</span>
        </div>
      ) : null}
    </Link>
  );
}

export function AppSidebar() {
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const cartCount = useCartStore((s) => s.lastKnownItemCount);

  return (
    <aside
      aria-label="Primary navigation"
      className={cn(
        'sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border bg-surface transition-[width] duration-200 lg:flex',
        collapsed ? 'w-20' : 'w-64',
      )}
    >
      <div className="flex h-16 items-center justify-between border-b border-border px-4">
        <BrandLogo compact={collapsed} />
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink lg:inline-flex"
        >
          {collapsed ? (
            <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
          ) : (
            <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      <nav className="flex flex-1 flex-col gap-1 overflow-y-auto p-3">
        {NAV_ITEMS.map(({ to, label, icon: Icon, ...rest }) => {
          const isEnd = 'end' in rest && rest.end;
          const isHighlight = 'highlight' in rest && rest.highlight;
          const isCart = 'isCart' in rest && rest.isCart;
          return (
            <NavLink
              key={to}
              to={to}
              end={isEnd}
              title={collapsed ? label : undefined}
              aria-label={collapsed ? label : undefined}
              className={({ isActive }) =>
                cn(
                  'relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-primary text-white shadow-sm'
                    : isHighlight
                      ? 'bg-secondary-soft/70 text-primary hover:bg-secondary-soft'
                      : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
                  collapsed ? 'justify-center px-0' : '',
                )
              }
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {!collapsed ? <span className="truncate">{label}</span> : null}
              {!collapsed && isCart && cartCount > 0 ? (
                <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-[10px] font-bold text-white tabular-nums">
                  {cartCount}
                </span>
              ) : collapsed && isCart && cartCount > 0 ? (
                <span className="absolute top-1 right-2 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[9px] font-bold text-white tabular-nums">
                  {cartCount}
                </span>
              ) : null}
            </NavLink>
          );
        })}
      </nav>
    </aside>
  );
}

export function MobileNavigation() {
  const open = useUiStore((s) => s.mobileNavOpen);
  const setOpen = useUiStore((s) => s.setMobileNavOpen);
  const cartCount = useCartStore((s) => s.lastKnownItemCount);

  return (
    <Drawer
      open={open}
      onClose={() => {
        setOpen(false);
      }}
      title="Navigation"
      side="left"
    >
      <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
        {NAV_ITEMS.map(({ to, label, icon: Icon, ...rest }) => {
          const isEnd = 'end' in rest && rest.end;
          const isCart = 'isCart' in rest && rest.isCart;
          return (
            <NavLink
              key={to}
              to={to}
              end={isEnd}
              onClick={() => {
                setOpen(false);
              }}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
                  isActive ? 'bg-primary text-white' : 'text-ink-muted hover:bg-surface-muted',
                )
              }
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{label}</span>
              {isCart && cartCount > 0 ? (
                <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-[10px] font-bold text-white tabular-nums">
                  {cartCount}
                </span>
              ) : null}
            </NavLink>
          );
        })}
      </nav>
    </Drawer>
  );
}

export function TopNavbar() {
  const setMobileNavOpen = useUiStore((s) => s.setMobileNavOpen);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const cartCount = useCartStore((s) => s.lastKnownItemCount);
  useCartQuery();
  const navigate = useNavigate();

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-border bg-surface/95 px-4 backdrop-blur lg:px-8">
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label="Open navigation menu"
          onClick={() => {
            setMobileNavOpen(true);
          }}
          className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-border text-ink lg:hidden"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>
        <div className="lg:hidden">
          <BrandLogo compact />
        </div>
        <div className="hidden items-center gap-2 lg:flex">
          <Badge variant="lime">Personalized</Badge>
          <span className="text-xs font-medium text-ink-muted">AI-powered food discovery</span>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        <Link
          to="/cart"
          aria-label="View cart"
          className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border text-ink-muted hover:bg-surface-muted hover:text-ink"
        >
          <ShoppingBag className="h-4 w-4" aria-hidden="true" />
          {cartCount > 0 ? (
            <span className="absolute -top-1 -right-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-white">
              {cartCount}
            </span>
          ) : null}
        </Link>

        <NotificationBell />

        <Dropdown
          trigger={
            <div className="flex items-center gap-2.5 rounded-xl border border-border py-1 pr-3 pl-1.5 hover:bg-surface-muted">
              <Avatar name={user?.email ?? 'User'} size="sm" />
              <span className="hidden max-w-36 truncate text-xs font-medium text-ink sm:inline">
                {user?.email ?? 'Account'}
              </span>
            </div>
          }
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              void navigate('/profile');
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-ink hover:bg-surface-muted"
          >
            <User className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            Profile
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              void navigate('/settings');
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-ink hover:bg-surface-muted"
          >
            <Settings className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            Settings
          </button>
          <div className="my-1 border-t border-border" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              void logout().then(() => navigate('/login'));
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-danger hover:bg-danger-soft"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign out
          </button>
        </Dropdown>
      </div>
    </header>
  );
}
