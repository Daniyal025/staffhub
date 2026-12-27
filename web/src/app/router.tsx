import { useEffect, type ComponentType } from 'react';
import { Outlet, type RouteObject } from 'react-router';
import { FullPageLoading } from '@/components/layout/full-page-loading';
import { RequireAdmin } from './admin-guards';
import { RequireSession, WorkspaceIndex, WorkspaceRoot } from './guards';
import { NotFoundPage, RouteErrorPage, WorkspaceNotFound } from './NotFoundPage';
import { operatorRoutes } from '@/operator/routes';
import { AppShell } from './shell/AppShell';
import { RouteAnnouncer } from './RouteAnnouncer';
import { SessionProvider } from './session';
import { watchSystemTheme } from './theme';

function SessionRoot() {
  useEffect(watchSystemTheme, []);
  return (
    <SessionProvider>
      <Outlet />
      <RouteAnnouncer />
    </SessionProvider>
  );
}

/**
 * A page loaded on first visit, so each area is its own chunk. `pick` names the export, which
 * keeps the import path checked by the compiler.
 */
function page<M>(load: () => Promise<M>, pick: (module: M) => ComponentType) {
  return async () => ({ Component: pick(await load()) });
}

/** Every page of the portal. Paths mirror the links the API puts in emails and notifications. */
export const routes: RouteObject[] = [
  {
    element: <SessionRoot />,
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
    children: [
      {
        path: '/',
        lazy: page(
          () => import('@/features/start/StartPage'),
          (m) => m.StartPage,
        ),
      },
      {
        path: '/find-workspace',
        lazy: page(
          () => import('@/features/auth/FindWorkspacePage'),
          (m) => m.FindWorkspacePage,
        ),
      },
      {
        path: '/signup',
        lazy: page(
          () => import('@/features/signup/SignupPage'),
          (m) => m.SignupPage,
        ),
      },
      {
        path: '/signup/check-email',
        lazy: page(
          () => import('@/features/signup/CheckEmailPage'),
          (m) => m.CheckEmailPage,
        ),
      },
      {
        path: '/verify-email',
        lazy: page(
          () => import('@/features/signup/VerifyEmailPage'),
          (m) => m.VerifyEmailPage,
        ),
      },
      {
        path: '/set-password',
        lazy: page(
          () => import('@/features/auth/SetPasswordPage'),
          (m) => m.SetPasswordPage,
        ),
      },
      {
        path: '/reset-password',
        lazy: page(
          () => import('@/features/auth/SetPasswordPage'),
          (m) => m.SetPasswordPage,
        ),
      },
      {
        path: '/try',
        lazy: page(
          () => import('@/features/demo/TryDemoPage'),
          (m) => m.TryDemoPage,
        ),
      },
      {
        path: '/delete-account',
        lazy: page(
          () => import('@/features/account-deletion/DeleteAccountPage'),
          (m) => m.DeleteAccountPage,
        ),
      },
      {
        path: '/privacy',
        lazy: page(
          () => import('@/features/legal/PrivacyPage'),
          (m) => m.PrivacyPage,
        ),
      },
      {
        path: '/w/:slug',
        element: <WorkspaceRoot />,
        children: [
          { index: true, element: <WorkspaceIndex /> },
          {
            path: 'login',
            lazy: page(
              () => import('@/features/auth/LoginPage'),
              (m) => m.LoginPage,
            ),
          },
          {
            path: 'forgot-password',
            lazy: page(
              () => import('@/features/auth/ForgotPasswordPage'),
              (m) => m.ForgotPasswordPage,
            ),
          },
          {
            element: <RequireSession />,
            children: [
              {
                element: <AppShell />,
                children: [
                  {
                    path: 'home',
                    lazy: page(
                      () => import('@/features/home/HomePage'),
                      (m) => m.HomePage,
                    ),
                  },
                  {
                    path: 'get-started',
                    lazy: page(
                      () => import('@/features/get-started/GetStartedPage'),
                      (m) => m.GetStartedPage,
                    ),
                  },
                  {
                    path: 'posts',
                    lazy: page(
                      () => import('@/features/posts/FeedPage'),
                      (m) => m.FeedPage,
                    ),
                  },
                  {
                    path: 'posts/:postId',
                    lazy: page(
                      () => import('@/features/posts/PostPage'),
                      (m) => m.PostPage,
                    ),
                  },
                  {
                    path: 'directory',
                    lazy: page(
                      () => import('@/features/directory/DirectoryPage'),
                      (m) => m.DirectoryPage,
                    ),
                  },
                  {
                    path: 'directory/:userId',
                    lazy: page(
                      () => import('@/features/directory/ProfilePage'),
                      (m) => m.ProfilePage,
                    ),
                  },
                  {
                    path: 'departments',
                    lazy: page(
                      () => import('@/features/departments/DepartmentsPage'),
                      (m) => m.DepartmentsPage,
                    ),
                  },
                  {
                    path: 'departments/:deptSlug',
                    lazy: page(
                      () => import('@/features/departments/DepartmentPage'),
                      (m) => m.DepartmentPage,
                    ),
                  },
                  {
                    path: 'leave',
                    lazy: page(
                      () => import('@/features/leave/LeavePage'),
                      (m) => m.LeavePage,
                    ),
                  },
                  {
                    path: 'leave/new',
                    lazy: page(
                      () => import('@/features/leave/RequestLeavePage'),
                      (m) => m.RequestLeavePage,
                    ),
                  },
                  {
                    path: 'leave/requests/:requestId',
                    lazy: page(
                      () => import('@/features/leave/RequestPage'),
                      (m) => m.RequestPage,
                    ),
                  },
                  {
                    path: 'leave/approvals',
                    lazy: page(
                      () => import('@/features/leave/ApprovalsPage'),
                      (m) => m.ApprovalsPage,
                    ),
                  },
                  {
                    path: 'leave/calendar',
                    lazy: page(
                      () => import('@/features/leave/CalendarPage'),
                      (m) => m.CalendarPage,
                    ),
                  },
                  {
                    path: 'helpdesk',
                    lazy: page(
                      () => import('@/features/helpdesk/TicketsPage'),
                      (m) => m.TicketsPage,
                    ),
                  },
                  {
                    path: 'helpdesk/new',
                    lazy: page(
                      () => import('@/features/helpdesk/NewTicketPage'),
                      (m) => m.NewTicketPage,
                    ),
                  },
                  {
                    path: 'helpdesk/tickets/:ticketId',
                    lazy: page(
                      () => import('@/features/helpdesk/TicketPage'),
                      (m) => m.TicketPage,
                    ),
                  },
                  {
                    path: 'documents',
                    lazy: page(
                      () => import('@/features/documents/DocumentsPage'),
                      (m) => m.DocumentsPage,
                    ),
                  },
                  {
                    path: 'documents/:documentId',
                    lazy: page(
                      () => import('@/features/documents/DocumentPage'),
                      (m) => m.DocumentPage,
                    ),
                  },
                  {
                    path: 'notifications',
                    lazy: page(
                      () => import('@/features/notifications/NotificationsPage'),
                      (m) => m.NotificationsPage,
                    ),
                  },
                  {
                    path: 'search',
                    lazy: page(
                      () => import('@/features/search/SearchPage'),
                      (m) => m.SearchPage,
                    ),
                  },
                  {
                    path: 'profile',
                    lazy: page(
                      () => import('@/features/profile/ProfilePage'),
                      (m) => m.MyProfilePage,
                    ),
                  },
                  {
                    path: 'admin',
                    element: <RequireAdmin />,
                    children: [
                      {
                        lazy: page(
                          () => import('@/features/admin-dashboard/AdminLayout'),
                          (m) => m.AdminLayout,
                        ),
                        children: [
                          {
                            index: true,
                            lazy: page(
                              () => import('@/features/admin-dashboard/AdminDashboardPage'),
                              (m) => m.AdminDashboardPage,
                            ),
                          },
                          {
                            path: 'users',
                            lazy: page(
                              () => import('@/features/admin-users/UsersPage'),
                              (m) => m.UsersPage,
                            ),
                          },
                          {
                            path: 'users/import',
                            lazy: page(
                              () => import('@/features/admin-users/ImportPage'),
                              (m) => m.ImportPage,
                            ),
                          },
                          {
                            path: 'users/:userId',
                            lazy: page(
                              () => import('@/features/admin-users/UserPage'),
                              (m) => m.UserPage,
                            ),
                          },
                          {
                            path: 'departments',
                            lazy: page(
                              () => import('@/features/admin-departments/DepartmentsAdminPage'),
                              (m) => m.DepartmentsAdminPage,
                            ),
                          },
                          {
                            path: 'departments/:deptSlug',
                            lazy: page(
                              () => import('@/features/admin-departments/DepartmentAdminPage'),
                              (m) => m.DepartmentAdminPage,
                            ),
                          },
                          {
                            path: 'posts',
                            lazy: page(
                              () => import('@/features/admin-posts/PostsAdminPage'),
                              (m) => m.PostsAdminPage,
                            ),
                          },
                          {
                            path: 'posts/new',
                            lazy: page(
                              () => import('@/features/admin-posts/PostEditorPage'),
                              (m) => m.PostEditorPage,
                            ),
                          },
                          {
                            path: 'posts/:postId',
                            lazy: page(
                              () => import('@/features/admin-posts/PostEditorPage'),
                              (m) => m.PostEditorPage,
                            ),
                          },
                          {
                            path: 'posts/:postId/reads',
                            lazy: page(
                              () => import('@/features/admin-posts/ReadsPage'),
                              (m) => m.ReadsPage,
                            ),
                          },
                          {
                            path: 'leave',
                            lazy: page(
                              () => import('@/features/admin-leave/LeaveAdminPage'),
                              (m) => m.LeaveAdminPage,
                            ),
                          },
                          {
                            path: 'leave/types',
                            lazy: page(
                              () => import('@/features/admin-leave/TypesPage'),
                              (m) => m.TypesPage,
                            ),
                          },
                          {
                            path: 'leave/holidays',
                            lazy: page(
                              () => import('@/features/admin-leave/HolidaysPage'),
                              (m) => m.HolidaysPage,
                            ),
                          },
                          {
                            path: 'leave/entitlements',
                            lazy: page(
                              () => import('@/features/admin-leave/EntitlementsPage'),
                              (m) => m.EntitlementsPage,
                            ),
                          },
                          {
                            path: 'helpdesk',
                            lazy: page(
                              () => import('@/features/admin-helpdesk/QueuePage'),
                              (m) => m.QueuePage,
                            ),
                          },
                          {
                            path: 'helpdesk/categories',
                            lazy: page(
                              () => import('@/features/admin-helpdesk/CategoriesPage'),
                              (m) => m.CategoriesPage,
                            ),
                          },
                          {
                            path: 'documents',
                            lazy: page(
                              () => import('@/features/admin-documents/DocumentsAdminPage'),
                              (m) => m.DocumentsAdminPage,
                            ),
                          },
                          {
                            path: 'audit-log',
                            lazy: page(
                              () => import('@/features/admin-audit/AuditLogPage'),
                              (m) => m.AuditLogPage,
                            ),
                          },
                          {
                            path: 'settings',
                            lazy: page(
                              () => import('@/features/admin-settings/SettingsPage'),
                              (m) => m.SettingsPage,
                            ),
                          },
                          { path: '*', element: <WorkspaceNotFound /> },
                        ],
                      },
                    ],
                  },
                  { path: '*', element: <WorkspaceNotFound /> },
                ],
              },
            ],
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  // The mobile app's bot check runs on the portal's origin and never boots a session.
  {
    path: '/mobile/bot-check',
    lazy: page(
      () => import('@/features/mobile/BotCheckBridgePage'),
      (m) => m.BotCheckBridgePage,
    ),
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
  },
  // The operator console has its own session and never boots the workspace one.
  {
    ...operatorRoutes,
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoading />,
  },
];
