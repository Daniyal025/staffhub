import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import { adminDashboardSchema, employeeDashboardSchema } from './dashboard.schemas';

registry.registerPath({
  method: 'get',
  path: '/api/v1/dashboard',
  tags: ['Dashboard'],
  summary: "The caller's home dashboard",
  description:
    'Leave balances, own ticket counts, pinned posts, upcoming holidays, approvals waiting and ' +
    'unread notifications.',
  security: bearerSecurity,
  responses: {
    200: {
      description: 'The dashboard',
      content: { 'application/json': { schema: employeeDashboardSchema } },
    },
    ...problemResponses(401),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/dashboard',
  tags: ['Dashboard (admin)'],
  summary: 'The workspace overview for admins',
  description:
    'Leave and ticket counts, headcount by department, the six-month leave trend, and storage ' +
    'and user usage against the workspace limits.',
  security: bearerSecurity,
  responses: {
    200: {
      description: 'The dashboard',
      content: { 'application/json': { schema: adminDashboardSchema } },
    },
    ...problemResponses(401, 403),
  },
});
