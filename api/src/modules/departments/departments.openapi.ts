import { z } from 'zod';
import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import {
  createDepartmentBody,
  createLinkBody,
  departmentLinkSchema,
  departmentListItemSchema,
  departmentListSchema,
  departmentPageSchema,
  updateDepartmentBody,
  updateLinkBody,
} from './departments.schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
const security = bearerSecurity;
const id = z.object({ id: z.uuid() });
const linkIds = z.object({ id: z.uuid(), linkId: z.uuid() });

const readTags = ['Departments'];
const adminTags = ['Admin: Departments'];

registry.registerPath({
  method: 'get',
  path: '/api/v1/departments',
  tags: readTags,
  summary: 'List departments with active member counts and heads',
  security,
  responses: {
    200: { description: 'All departments, by name', ...json(departmentListSchema) },
    ...problemResponses(401),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/departments/{slug}',
  tags: readTags,
  summary: 'A department page: active members and quick links',
  security,
  request: { params: z.object({ slug: z.string() }) },
  responses: {
    200: { description: 'The department page', ...json(departmentPageSchema) },
    ...problemResponses(401, 404),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/departments',
  tags: adminTags,
  summary: 'Create a department',
  description:
    'The slug is derived from the name (lowercase ASCII, dashes, at most 60 characters). The head must be an active user.',
  security,
  request: { body: json(createDepartmentBody) },
  responses: {
    201: { description: 'Created', ...json(departmentListItemSchema) },
    ...problemResponses(400, 401, 403, 409, 422),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/api/v1/admin/departments/{id}',
  tags: adminTags,
  summary: 'Update a department',
  description: 'Renaming keeps the slug. Send headUserId null to clear the head.',
  security,
  request: { params: id, body: json(updateDepartmentBody) },
  responses: {
    200: { description: 'Updated', ...json(departmentListItemSchema) },
    ...problemResponses(400, 401, 403, 404, 409, 422),
  },
});

registry.registerPath({
  method: 'delete',
  path: '/api/v1/admin/departments/{id}',
  tags: adminTags,
  summary: 'Delete a department with no members, posts or folders',
  security,
  request: { params: id },
  responses: {
    204: { description: 'Deleted' },
    ...problemResponses(400, 401, 403, 404, 409),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/departments/{id}/links',
  tags: adminTags,
  summary: 'Add a quick link to a department page',
  security,
  request: { params: id, body: json(createLinkBody) },
  responses: {
    201: { description: 'Created', ...json(departmentLinkSchema) },
    ...problemResponses(400, 401, 403, 404),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/api/v1/admin/departments/{id}/links/{linkId}',
  tags: adminTags,
  summary: 'Update a quick link',
  security,
  request: { params: linkIds, body: json(updateLinkBody) },
  responses: {
    200: { description: 'Updated', ...json(departmentLinkSchema) },
    ...problemResponses(400, 401, 403, 404),
  },
});

registry.registerPath({
  method: 'delete',
  path: '/api/v1/admin/departments/{id}/links/{linkId}',
  tags: adminTags,
  summary: 'Delete a quick link',
  security,
  request: { params: linkIds },
  responses: {
    204: { description: 'Deleted' },
    ...problemResponses(400, 401, 403, 404),
  },
});
