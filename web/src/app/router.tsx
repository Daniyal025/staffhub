import { Outlet, type RouteObject } from 'react-router';
import { StartPage } from '@/features/start/StartPage';
import { RequireSession, WorkspaceIndex, WorkspaceRoot } from './guards';
import { NotFoundPage, RouteErrorPage } from './NotFoundPage';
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
      page('/find-workspace', 'Find your workspace'),
      page('/signup', 'Create a workspace'),
      page('/signup/check-email', 'Check your email'),
      page('/verify-email', 'Confirm your email'),
      page('/set-password', 'Set your password'),
      page('/reset-password', 'Choose a new password'),
      page('/try', 'Try StaffHub'),
      page('/delete-account', 'Delete your account'),
      {
        path: '/w/:slug',
        element: <WorkspaceRoot />,
        children: [
          { index: true, element: <WorkspaceIndex /> },
          page('login', 'Sign in'),
          page('forgot-password', 'Reset your password'),
          {
            element: <RequireSession />,
            children: [
              page('home', 'Home'),
              page('get-started', 'Get started'),
              page('posts', 'News'),
              page('posts/:postId', 'Post'),
              page('directory', 'Directory'),
              page('directory/:userId', 'Profile'),
              page('departments', 'Departments'),
              page('departments/:deptSlug', 'Department'),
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
              page('notifications', 'Notifications'),
              page('search', 'Search'),
              page('profile', 'Your profile'),
              { path: '*', element: <NotFoundPage /> },
            ],
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
