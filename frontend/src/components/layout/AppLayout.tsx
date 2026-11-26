import { useEffect, useRef, useState } from 'react';
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigate
} from 'react-router-dom';

import { useQuery } from '@tanstack/react-query';

import {
  BarChart3,
  Bell,
  ChevronsLeft,
  ChevronsRight,
  FileUp,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Search,
  Settings,
  ShoppingBag,
  Sparkles,
  Sun,
  Users,
  X
} from 'lucide-react';

import { useAuth } from '../../context/AuthContext';
import { shopifyService } from '../../services/crmService';
import { cx } from '../../utils/format';

const nav = [
  {
    to: '/',
    label: 'Dashboard',
    icon: LayoutDashboard,
    end: true
  },
  {
    to: '/orders',
    label: 'Orders',
    icon: Package
  },
  {
    to: '/customers',
    label: 'Customers',
    icon: Users
  },
  {
    to: '/import',
    label: 'Bulk Import',
    icon: FileUp,
    roles: ['MANAGER']
  },
  {
    to: '/ai',
    label: 'AI Insights',
    icon: Sparkles
  },
  {
    to: '/shopify',
    label: 'Shopify Integration',
    icon: ShoppingBag
  },
  {
    to: '/reports',
    label: 'Reports & Analytics',
    icon: BarChart3
  },
  {
    to: '/settings',
    label: 'Settings',
    icon: Settings
  }
];

const crumbNames: Record<string, string> = {
  orders: 'Orders',
  new: 'New order',
  customers: 'Customers',
  import: 'Bulk Import',
  ai: 'AI Insights',
  shopify: 'Shopify Integration',
  reports: 'Reports & Analytics',
  settings: 'Settings',
  edit: 'Edit'
};

/* =========================================
   OrderSync CRM Logo
========================================= */

function BrandLogo({ collapsed }: { collapsed: boolean }) {
  return (
    <div
      className={cx(
        'flex min-w-0 items-center gap-2.5',
        collapsed && 'justify-center'
      )}
      title="OrderSync CRM"
    >
      <svg
        viewBox="0 0 80 80"
        className="h-10 w-10 shrink-0"
        aria-hidden="true"
      >
        <rect
          width="80"
          height="80"
          rx="21"
          fill="#064e3b"
        />

        <path
          d="M20 29L40 18L60 29L40 40Z"
          fill="#a7f3d0"
        />

        <path
          d="M20 29V51L40 63V40Z"
          fill="#34d399"
        />

        <path
          d="M40 40L60 29V51L40 63Z"
          fill="#10b981"
        />

        <circle
          cx="60"
          cy="57"
          r="13"
          fill="#064e3b"
        />

        <circle
          cx="60"
          cy="57"
          r="10"
          fill="#ecfdf5"
        />

        <path
          d="M55 57L59 61L65 53"
          fill="none"
          stroke="#047857"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {!collapsed && (
        <div className="min-w-0">
          <div className="whitespace-nowrap text-[17px] font-extrabold leading-tight tracking-tight text-white">
            OrderSync
            <span className="ml-1 text-emerald-300">
              CRM
            </span>
          </div>

          <div className="mt-0.5 whitespace-nowrap text-[10px] font-medium tracking-wide text-emerald-100/70">
            Shopify Order Management
          </div>
        </div>
      )}
    </div>
  );
}

/* =========================================
   Application Layout
========================================= */

export function AppLayout() {
  const { user, logout, can } = useAuth();

  const nav2 = useNavigate();
  const loc = useLocation();

  const [collapsed, setCollapsed] = useState(
    localStorage.getItem('sidebar') === '1'
  );

  const [mobile, setMobile] = useState(false);
  const [menu, setMenu] = useState(false);

  const [dark, setDark] = useState(
    document.documentElement.classList.contains('dark')
  );

  const [q, setQ] = useState('');

  const menuRef = useRef<HTMLDivElement>(null);

  /* Shopify Connection Status */

  const status = useQuery({
    queryKey: ['shopify-status'],
    queryFn: shopifyService.status,
    refetchInterval: 60_000
  });

  /* Failed Webhook Notifications */

  const failed = useQuery({
    queryKey: ['webhook-failed'],
    queryFn: () =>
      shopifyService.events({
        status: 'FAILED',
        pageSize: 5
      }),
    refetchInterval: 60_000
  });

  useEffect(() => {
    setMobile(false);
  }, [loc.pathname]);

  useEffect(() => {
    const h = (e: MouseEvent) =>
      !menuRef.current?.contains(e.target as Node) &&
      setMenu(false);

    document.addEventListener('mousedown', h);

    return () => {
      document.removeEventListener('mousedown', h);
    };
  }, []);

  /* Theme Toggle */

  const toggleTheme = () => {
    const d = !dark;

    setDark(d);

    document.documentElement.classList.toggle(
      'dark',
      d
    );

    localStorage.setItem(
      'theme',
      d ? 'dark' : 'light'
    );
  };

  const crumbs = loc.pathname
    .split('/')
    .filter(Boolean);

  /* =========================================
     Sidebar
  ========================================= */

  const sidebar = (
    <div className="flex h-full flex-col bg-brand-900 text-brand-50">

      {/* Updated Brand Logo and Name */}

      <div
        className={cx(
          'flex h-14 shrink-0 items-center border-b border-white/10 px-4',
          collapsed && 'justify-center px-0'
        )}
      >
        <BrandLogo collapsed={collapsed} />
      </div>

      {/* Navigation */}

      <nav className="flex-1 space-y-0.5 overflow-y-auto p-2.5">
        {nav
          .filter(
            (n) =>
              !n.roles ||
              can(...(n.roles as any))
          )
          .map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              title={collapsed ? label : undefined}
              className={({ isActive }) =>
                cx(
                  'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold transition-colors',

                  collapsed &&
                    'justify-center px-0',

                  isActive
                    ? 'bg-white/15 text-white'
                    : 'text-brand-100/80 hover:bg-white/10 hover:text-white'
                )
              }
            >
              <Icon className="h-[18px] w-[18px] shrink-0" />

              {!collapsed && label}
            </NavLink>
          ))}
      </nav>

      {/* Sidebar Collapse Button */}

      <button
        onClick={() => {
          setCollapsed(!collapsed);

          localStorage.setItem(
            'sidebar',
            collapsed ? '0' : '1'
          );
        }}
        className="m-2.5 hidden items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold text-brand-100/70 hover:bg-white/10 lg:flex"
      >
        {collapsed ? (
          <ChevronsRight className="h-4 w-4" />
        ) : (
          <>
            <ChevronsLeft className="h-4 w-4" />
            Collapse
          </>
        )}
      </button>
    </div>
  );

  /* =========================================
     Main Layout
  ========================================= */

  return (
    <div className="min-h-screen">

      {/* Desktop Sidebar */}

      <aside
        className={cx(
          'fixed inset-y-0 left-0 z-30 hidden transition-[width] lg:block',
          collapsed ? 'w-[68px]' : 'w-60'
        )}
      >
        {sidebar}
      </aside>

      {/* Mobile Sidebar */}

      {mobile && (
        <div className="fixed inset-0 z-40 lg:hidden">

          <div
            className="absolute inset-0 bg-ink-950/50"
            onClick={() => setMobile(false)}
          />

          <div className="relative h-full w-64">

            <button
              aria-label="Close menu"
              className="absolute right-2 top-3 z-10 text-white"
              onClick={() => setMobile(false)}
            >
              <X className="h-5 w-5" />
            </button>

            {sidebar}
          </div>
        </div>
      )}

      {/* Main Content Wrapper */}

      <div
        className={cx(
          'transition-[padding]',
          collapsed
            ? 'lg:pl-[68px]'
            : 'lg:pl-60'
        )}
      >

        {/* Header */}

        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-ink-200 bg-white/90 px-4 backdrop-blur dark:border-ink-800 dark:bg-ink-900/90">

          {/* Mobile Menu Button */}

          <button
            className="btn-ghost !p-2 lg:hidden"
            onClick={() => setMobile(true)}
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>

          {/* Global Search */}

          <form
            className="relative hidden max-w-sm flex-1 sm:block"
            onSubmit={(e) => {
              e.preventDefault();

              if (q.trim()) {
                nav2(
                  `/orders?q=${encodeURIComponent(
                    q.trim()
                  )}`
                );
              }
            }}
          >
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-ink-400" />

            <input
              className="input !pl-9"
              placeholder="Search orders, customers, products…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </form>

          {/* Breadcrumb Navigation */}

          <nav
            aria-label="Breadcrumb"
            className="ml-1 hidden min-w-0 items-center gap-1.5 truncate text-sm text-ink-500 xl:flex"
          >
            <Link
              to="/"
              className="hover:text-ink-900 dark:hover:text-white"
            >
              Home
            </Link>

            {crumbs.map((c, i) => (
              <span
                key={i}
                className="flex items-center gap-1.5"
              >
                <span>/</span>

                <span
                  className={
                    i === crumbs.length - 1
                      ? 'font-semibold text-ink-900 dark:text-white'
                      : ''
                  }
                >
                  {crumbNames[c] ??
                    (c.length > 12
                      ? 'Details'
                      : c)}
                </span>
              </span>
            ))}
          </nav>

          {/* Header Right Actions */}

          <div className="ml-auto flex items-center gap-2">

            {/* Shopify Connection */}

            <Link
              to="/shopify"
              className={cx(
                'hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset sm:flex',

                status.data?.connected
                  ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
                  : 'bg-amber-50 text-amber-800 ring-amber-600/20'
              )}
            >
              <span
                className={cx(
                  'h-1.5 w-1.5 rounded-full',

                  status.data?.connected
                    ? 'bg-emerald-500'
                    : 'bg-amber-500'
                )}
              />

              {status.data?.connected
                ? status.data.store?.shopDomain
                : 'Demo mode · Shopify not connected'}
            </Link>

            {/* Notifications */}

            <Link
              to="/shopify"
              className="btn-ghost relative !p-2"
              aria-label="Notifications"
            >
              <Bell className="h-[18px] w-[18px]" />

              {!!failed.data?.meta.total && (
                <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                  {failed.data.meta.total}
                </span>
              )}
            </Link>

            {/* Dark / Light Theme */}

            <button
              className="btn-ghost !p-2"
              onClick={toggleTheme}
              aria-label="Toggle theme"
            >
              {dark ? (
                <Sun className="h-[18px] w-[18px]" />
              ) : (
                <Moon className="h-[18px] w-[18px]" />
              )}
            </button>

            {/* User Profile */}

            <div
              className="relative"
              ref={menuRef}
            >
              <button
                onClick={() => setMenu(!menu)}
                className="flex items-center gap-2 rounded-lg p-1 hover:bg-ink-100 dark:hover:bg-ink-800"
                aria-label="Account menu"
              >
                <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-700 text-xs font-bold text-white">
                  {user?.name
                    .slice(0, 1)
                    .toUpperCase()}
                </span>
              </button>

              {/* Account Dropdown */}

              {menu && (
                <div className="card absolute right-0 mt-2 w-56 p-1.5 shadow-pop">

                  <div className="border-b border-ink-100 px-3 py-2 dark:border-ink-800">

                    <p className="truncate text-sm font-bold">
                      {user?.name}
                    </p>

                    <p className="truncate text-xs text-ink-500">
                      {user?.email} ·{' '}
                      {user?.role.toLowerCase()}
                    </p>

                  </div>

                  <Link
                    to="/settings"
                    className="block rounded-md px-3 py-2 text-sm hover:bg-ink-100 dark:hover:bg-ink-800"
                    onClick={() => setMenu(false)}
                  >
                    Profile & settings
                  </Link>

                  <button
                    onClick={logout}
                    className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50 dark:hover:bg-ink-800"
                  >
                    <LogOut className="h-4 w-4" />

                    Sign out
                  </button>

                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}

        <main className="mx-auto max-w-[1400px] p-4 sm:p-6">
          <Outlet />
        </main>

      </div>
    </div>
  );
}