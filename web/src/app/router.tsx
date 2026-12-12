import { useEffect } from 'react';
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
import { LeavePage } from '@/features/leave/LeavePage';
import { RequestLeavePage } from '@/features/leave/RequestLeavePage';
import { RequestPage } from '@/features/leave/RequestPage';
import { ApprovalsPage } from '@/features/leave/ApprovalsPage';
import { CalendarPage } from '@/features/leave/CalendarPage';
import { TicketsPage } from '@/features/helpdesk/TicketsPage';
import { NewTicketPage } from '@/features/helpdesk/NewTicketPage';
import { TicketPage } from '@/features/helpdesk/TicketPage';
import { DocumentsPage } from '@/features/documents/DocumentsPage';
import { DocumentPage } from '@/features/documents/DocumentPage';
import { DeleteAccountPage } from '@/features/account-deletion/DeleteAccountPage';
import { MyProfilePage } from '@/features/profile/ProfilePage';
import { HomePage } from '@/features/home/HomePage';
import { GetStartedPage } from '@/features/get-started/GetStartedPage';
import { NotificationsPage } from '@/features/notifications/NotificationsPage';
import { SearchPage } from '@/features/search/SearchPage';
import { StartPage } from '@/features/start/StartPage';
import { RequireSession, WorkspaceIndex, WorkspaceRoot } from './guards';
import { NotFoundPage, RouteErrorPage, WorkspaceNotFound } from './NotFoundPage';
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
      { path: '/delete-account', element: <DeleteAccountPage /> },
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
                  { path: 'leave', element: <LeavePage /> },
                  { path: 'leave/new', element: <RequestLeavePage /> },
                  { path: 'leave/requests/:requestId', element: <RequestPage /> },
                  { path: 'leave/approvals', element: <ApprovalsPage /> },
                  { path: 'leave/calendar', element: <CalendarPage /> },
                  { path: 'helpdesk', element: <TicketsPage /> },
                  { path: 'helpdesk/new', element: <NewTicketPage /> },
                  { path: 'helpdesk/tickets/:ticketId', element: <TicketPage /> },
                  { path: 'documents', element: <DocumentsPage /> },
                  { path: 'documents/:documentId', element: <DocumentPage /> },
                  { path: 'notifications', element: <NotificationsPage /> },
                  { path: 'search', element: <SearchPage /> },
                  { path: 'profile', element: <MyProfilePage /> },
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
