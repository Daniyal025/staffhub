import { Outlet, type RouteObject } from 'react-router';
import { FindWorkspacePage } from '@/features/auth/FindWorkspacePage';
import { ForgotPasswordPage } from '@/features/auth/ForgotPasswordPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { SetPasswordPage } from '@/features/auth/SetPasswordPage';
import { CheckEmailPage } from '@/features/signup/CheckEmailPage';
import { SignupPage } from '@/features/signup/SignupPage';
import { VerifyEmailPage } from '@/features/signup/VerifyEmailPage';
import { TryDemoPage } from '@/features/demo/TryDemoPage';
import { FeedPage } from '@/features/posts/FeedPage';
import { PostPage } from '@/features/posts/PostPage';
import { DirectoryPage } from '@/features/directory/DirectoryPage';
import { ProfilePage } from '@/features/directory/ProfilePage';
import { DepartmentsPage } from '@/features/departments/DepartmentsPage';
import { DepartmentPage } from '@/features/departments/DepartmentPage';
import { HomePage } from '@/features/home/HomePage';
import { GetStartedPage } from '@/features/get-started/GetStartedPage';
import { NotificationsPage } from '@/features/notifications/NotificationsPage';
import { SearchPage } from '@/features/search/SearchPage';
import { StartPage } from '@/features/start/StartPage';
import { RequireSession, WorkspaceIndex, WorkspaceRoot } from './guards';
import { NotFoundPage, RouteErrorPage, WorkspaceNotFound } from './NotFoundPage';
import { AppShell } from './shell/AppShell';
import { Placeholder } from './Placeholder';
import { SessionProvider } from './session';

function SessionRoot() {
  return (
    <SessionProvider>
      <Outlet />
    </SessionProvider>
  );
}

const page = (path: string, title: string): RouteObject => ({
  path,
  element: <Placeholder title={title} />,
});

/** Every page of the portal. Paths mirror the links the API puts in emails and notifications. */
export const routes: RouteObject[] = [
  {
    element: <SessionRoot />,
    errorElement: <RouteErrorPage />,
    children: [
      { path: '/', element: <StartPage /> },
      { path: '/find-workspace', element: <FindWorkspacePage /> },
      { path: '/signup', element: <SignupPage /> },
      { path: '/signup/check-email', element: <CheckEmailPage /> },
      { path: '/verify-email', element: <VerifyEmailPage /> },
      { path: '/set-password', element: <SetPasswordPage /> },
      { path: '/reset-password', element: <SetPasswordPage /> },
      { path: '/try', element: <TryDemoPage /> },
      page('/delete-account', 'Delete your account'),
      {
        path: '/w/:slug',
        element: <WorkspaceRoot />,
        children: [
          { index: true, element: <WorkspaceIndex /> },
          { path: 'login', element: <LoginPage /> },
          { path: 'forgot-password', element: <ForgotPasswordPage /> },
          {
            element: <RequireSession />,
            children: [
              {
                element: <AppShell />,
                children: [
                  { path: 'home', element: <HomePage /> },
                  { path: 'get-started', element: <GetStartedPage /> },
                  { path: 'posts', element: <FeedPage /> },
                  { path: 'posts/:postId', element: <PostPage /> },
                  { path: 'directory', element: <DirectoryPage /> },
                  { path: 'directory/:userId', element: <ProfilePage /> },
                  { path: 'departments', element: <DepartmentsPage /> },
                  { path: 'departments/:deptSlug', element: <DepartmentPage /> },
                  page('leave', 'Leave'),
                  page('leave/new', 'Request leave'),
                  page('leave/requests/:requestId', 'Leave request'),
                  page('leave/approvals', 'Approvals'),
                  page('leave/calendar', 'Team calendar'),
                  page('helpdesk', 'Helpdesk'),
                  page('helpdesk/new', 'Raise a ticket'),
                  page('helpdesk/tickets/:ticketId', 'Ticket'),
                  page('documents', 'Documents'),
                  page('documents/:documentId', 'Document'),
                  { path: 'notifications', element: <NotificationsPage /> },
                  { path: 'search', element: <SearchPage /> },
                  page('profile', 'Your profile'),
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
];
