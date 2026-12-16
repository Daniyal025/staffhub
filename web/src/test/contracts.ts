import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { http, HttpResponse, type JsonBodyType } from 'msw';

/** Each committed API contract fixture and the GET path it answers (see api/test/contracts). */
export const CONTRACT_PATHS = {
  'auth-me': '/api/v1/auth/me',
  'posts-feed': '/api/v1/posts',
  'post-detail': '/api/v1/posts/:postId',
  notifications: '/api/v1/notifications',
  'notifications-unread-count': '/api/v1/notifications/unread-count',
  directory: '/api/v1/directory',
  'directory-profile': '/api/v1/directory/:userId',
  departments: '/api/v1/departments',
  'leave-types': '/api/v1/leave/types',
  'leave-balances': '/api/v1/leave/balances',
  'leave-requests': '/api/v1/leave/requests',
  'leave-request': '/api/v1/leave/requests/:leaveRequestId',
  'leave-approvals': '/api/v1/leave/approvals',
  'leave-calendar': '/api/v1/leave/calendar',
  'leave-holidays': '/api/v1/leave/holidays',
  'helpdesk-categories': '/api/v1/helpdesk/categories',
  'helpdesk-tickets': '/api/v1/helpdesk/tickets',
  'helpdesk-ticket': '/api/v1/helpdesk/tickets/:ticketId',
  'helpdesk-comments': '/api/v1/helpdesk/tickets/:ticketId/comments',
  'helpdesk-events': '/api/v1/helpdesk/tickets/:ticketId/events',
  'helpdesk-attachments': '/api/v1/helpdesk/tickets/:ticketId/attachments',
  'admin-helpdesk-queue': '/api/v1/admin/helpdesk/tickets',
  organization: '/api/v1/organization',
  dashboard: '/api/v1/dashboard',
  'admin-dashboard': '/api/v1/admin/dashboard',
  'admin-audit-log': '/api/v1/admin/audit-log',
  'admin-users': '/api/v1/admin/users',
  'admin-posts': '/api/v1/admin/posts',
  'admin-leave-types': '/api/v1/admin/leave/types',
  'admin-entitlements': '/api/v1/admin/leave/entitlements',
  'admin-folders': '/api/v1/documents/folders',
  search: '/api/v1/search',
  'operator-overview': '/api/v1/operator/overview',
  'operator-workspaces': '/api/v1/operator/workspaces',
  'operator-abuse-reports': '/api/v1/operator/abuse-reports',
} as const;

export type ContractName = keyof typeof CONTRACT_PATHS;

export const FIXTURES_DIR = join(import.meta.dirname, '../../../api/test/fixtures/contracts');

/** A fresh copy of a committed API response, so tests can change it freely. */
export function contractFixture(name: ContractName): unknown {
  return JSON.parse(readFileSync(join(FIXTURES_DIR, `${name}.json`), 'utf8'));
}

/** Serves every contract fixture at its path; tests override with server.use(...). */
export const defaultHandlers = (Object.keys(CONTRACT_PATHS) as ContractName[]).map((name) =>
  http.get(CONTRACT_PATHS[name], () => HttpResponse.json(contractFixture(name) as JsonBodyType)),
);
