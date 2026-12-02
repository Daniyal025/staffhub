import { z } from 'zod';
import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import {
  adminUserIdParams,
  adminUserPageSchema,
  adminUserSchema,
  createAdminUserBody,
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
    'Creates the user with no usable password and emails a set-password link valid for 72 hours.',
  security,
  request: { body: json(createAdminUserBody) },
  responses: {
    201: { description: 'Created', ...json(adminUserSchema) },
    ...problemResponses(400, 401, 403, 409, 422),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/api/v1/admin/users/{id}',
  tags,
  summary: 'Edit a user',
  description:
    'Demo accounts reject email and role changes (DEMO_PROTECTED). You cannot change your own role (CANNOT_MODIFY_SELF) or demote the last active admin (LAST_ADMIN). A manager that would create a loop is MANAGER_CYCLE.',
  security,
  request: { params: adminUserIdParams, body: json(updateAdminUserBody) },
  responses: {
    200: { description: 'Updated', ...json(adminUserSchema) },
    ...problemResponses(400, 401, 403, 404, 409, 422),
  },
});
