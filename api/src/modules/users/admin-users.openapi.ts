import { z } from 'zod';
import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import {
  adminUserIdParams,
  adminUserPageSchema,
  adminUserSchema,
  createAdminUserBody,
  exportAdminUsersQuery,
  importAdminUsersBody,
  importAdminUsersResultSchema,
  listAdminUsersQuery,
  updateAdminUserBody,
} from './admin-users.schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
const security = bearerSecurity;
const tags = ['Admin: Users'];

registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/users',
  tags,
  summary: 'List users',
  description:
    'Sorted by name. `search` matches name, job title, location and the part of the email before the @ by word prefix.',
  security,
  request: { query: listAdminUsersQuery },
  responses: {
    200: { description: 'A page of users', ...json(adminUserPageSchema) },
    ...problemResponses(400, 401, 403),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/users/{id}',
  tags,
  summary: 'Get one user',
  security,
  request: { params: adminUserIdParams },
  responses: {
    200: { description: 'The user', ...json(adminUserSchema) },
    ...problemResponses(400, 401, 403, 404),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/users',
  tags,
  summary: 'Invite a user',
  description:
    'Creates the user with no usable password and emails a set-password link valid for 72 hours. A workspace at its active-user limit is refused with USER_LIMIT_REACHED (422), and one that has sent its daily invitation limit with INVITE_LIMIT_REACHED (429).',
  security,
  request: { body: json(createAdminUserBody) },
  responses: {
    201: { description: 'Created', ...json(adminUserSchema) },
    ...problemResponses(400, 401, 403, 409, 422, 429),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/api/v1/admin/users/{id}',
  tags,
  summary: 'Edit a user',
  description:
    'You cannot change your own role (CANNOT_MODIFY_SELF) or demote the last active admin (LAST_ADMIN). A manager that would create a loop is MANAGER_CYCLE.',
  security,
  request: { params: adminUserIdParams, body: json(updateAdminUserBody) },
  responses: {
    200: { description: 'Updated', ...json(adminUserSchema) },
    ...problemResponses(400, 401, 403, 404, 409, 422),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/users/export.csv',
  tags,
  summary: 'Export users as CSV',
  description:
    'Same filters as the list, no pagination, at most 5,000 rows. UTF-8 with a BOM; cells that would run as spreadsheet formulas are prefixed with an apostrophe. Audited as `user.exported`.',
  security,
  request: { query: exportAdminUsersQuery },
  responses: {
    200: { description: 'The CSV file', content: { 'text/csv': { schema: z.string() } } },
    ...problemResponses(400, 401, 403),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/users/{id}/deactivate',
  tags,
  summary: 'Deactivate a user',
  description:
    'Ends every session. You cannot deactivate yourself (CANNOT_MODIFY_SELF), the last active admin (LAST_ADMIN). Already inactive users return 200 unchanged.',
  security,
  request: { params: adminUserIdParams },
  responses: {
    200: { description: 'The deactivated user', ...json(adminUserSchema) },
    ...problemResponses(400, 401, 403, 404, 409),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/users/{id}/reactivate',
  tags,
  summary: 'Reactivate a user',
  description:
    'Idempotent: an active user is returned unchanged. A workspace at its active-user limit is refused with USER_LIMIT_REACHED (422).',
  security,
  request: { params: adminUserIdParams },
  responses: {
    200: { description: 'The reactivated user', ...json(adminUserSchema) },
    ...problemResponses(400, 401, 403, 404, 422),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/users/{id}/reset-password',
  tags,
  summary: 'Email a password reset link',
  description:
    'Sends a reset link valid for 1 hour. Inactive users get 422 (Reactivate the user first).',
  security,
  request: { params: adminUserIdParams },
  responses: {
    202: { description: 'The email was sent', ...json(z.object({})) },
    ...problemResponses(400, 401, 403, 404, 422),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/users/import',
  tags,
  summary: 'Invite a batch of people',
  description:
    'Invites 1 to 100 people in one all-or-nothing request: if any row fails, nobody is invited. Room for every row is checked once against the active-user limit (422 USER_LIMIT_REACHED) and the daily invitation limit (429 INVITE_LIMIT_REACHED). Problems point at their row, such as users.2.email for an email listed twice (400) or already in use (409 EMAIL_TAKEN). Each person gets the same invitation email as a single invite.',
  security,
  request: { body: json(importAdminUsersBody) },
  responses: {
    201: { description: 'Everyone was invited', ...json(importAdminUsersResultSchema) },
    ...problemResponses(400, 401, 403, 409, 422, 429),
  },
});
