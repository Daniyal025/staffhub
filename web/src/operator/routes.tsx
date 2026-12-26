import { useEffect, type ComponentType } from 'react';
import { Navigate, NavLink, Outlet, useLocation, type RouteObject } from 'react-router';
import { Button } from '@/components/ui/button';
import { watchSystemTheme } from '@/app/theme';
import { cn } from '@/lib/cn';
import { OperatorSessionProvider, useOperatorSession } from './session';
import { productName } from '@/lib/product';

function page<M>(load: () => Promise<M>, pick: (module: M) => ComponentType) {
  return async () => ({ Component: pick(await load()) });
}

function OperatorRoot() {
  useEffect(watchSystemTheme, []);
  return (
    <OperatorSessionProvider>
      <Outlet />
    </OperatorSessionProvider>
  );
}

const NAV = [
  { to: '/operator', label: 'Overview', end: true },
  { to: '/operator/workspaces', label: 'Workspaces', end: false },
  { to: '/operator/abuse-reports', label: 'Abuse reports', end: false },
  { to: '/operator/audit-log', label: 'Audit log', end: false },
];

/** Console pages: signed-out operators go to sign in, and come back here afterwards. */
function RequireOperator() {
  const session = useOperatorSession();
  const location = useLocation();
  if (session.status === 'signedOut') {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/operator/login?next=${next}`} replace />;
  }
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-gutter-narrow py-3 sm:px-gutter">
          <span className="text-lg font-semibold">{productName} operator</span>
          <nav aria-label="Operator" className="flex flex-wrap gap-1">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'rounded-control px-3 py-1.5 text-sm font-semibold text-ink-muted hover:bg-ink/5 hover:text-ink',
                    isActive &&
                      'bg-primary-soft text-primary hover:bg-primary-soft hover:text-primary',
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            {session.email ? <span className="text-sm text-ink-muted">{session.email}</span> : null}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                session.signOut();
              }}
            >
              Sign out
            </Button>
          </div>
        </div>
      </header>
      <main
        id="main"
        className="mx-auto flex max-w-6xl flex-col gap-6 px-gutter-narrow py-8 sm:px-gutter"
      >
        <Outlet />
      </main>
    </div>
  );
}

/** The platform operator's console, outside every workspace and its session. */
export const operatorRoutes: RouteObject = {
  path: '/operator',
  element: <OperatorRoot />,
  children: [
    {
      path: 'login',
      lazy: page(
        () => import('./LoginPage'),
        (m) => m.OperatorLoginPage,
      ),
    },
    {
      element: <RequireOperator />,
      children: [
        {
          index: true,
          lazy: page(
            () => import('./OverviewPage'),
            (m) => m.OverviewPage,
          ),
        },
        {
          path: 'workspaces',
          lazy: page(
            () => import('./WorkspacesPage'),
            (m) => m.WorkspacesPage,
          ),
        },
        {
          path: 'workspaces/:workspaceId',
          lazy: page(
            () => import('./WorkspacePage'),
            (m) => m.WorkspacePage,
          ),
        },
        {
          path: 'abuse-reports',
          lazy: page(
            () => import('./AbuseReportsPage'),
            (m) => m.AbuseReportsPage,
          ),
        },
        {
          path: 'audit-log',
          lazy: page(
            () => import('./AuditLogPage'),
            (m) => m.OperatorAuditLogPage,
          ),
        },
      ],
    },
  ],
};
