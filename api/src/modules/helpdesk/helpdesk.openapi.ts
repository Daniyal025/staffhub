import { z } from 'zod';
import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import {
  createCategoryBody,
  idParams,
  ticketCategoryListSchema,
  ticketCategorySchema,
  updateCategoryBody,
} from './helpdesk.schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
const adminTags = ['Helpdesk (admin)'];
const security = bearerSecurity;
const ADMIN = '/api/v1/admin/helpdesk';

registry.registerPath({
  method: 'get',
  path: `${ADMIN}/categories`,
  tags: adminTags,
  summary: 'Every helpdesk category, by position then name',
  security,
  responses: {
    200: { description: 'The categories', ...json(ticketCategoryListSchema) },
    ...problemResponses(401, 403),
  },
});

registry.registerPath({
  method: 'post',
  path: `${ADMIN}/categories`,
  tags: adminTags,
  summary: 'Create a helpdesk category',
  description: 'Names are unique per workspace, ignoring case (409 TICKET_CATEGORY_EXISTS).',
  security,
  request: { body: json(createCategoryBody) },
  responses: {
    201: { description: 'The new category', ...json(ticketCategorySchema) },
    ...problemResponses(400, 401, 403, 409),
  },
});

registry.registerPath({
  method: 'patch',
  path: `${ADMIN}/categories/{id}`,
  tags: adminTags,
  summary: 'Rename, reorder or deactivate a helpdesk category',
  description: 'An inactive category keeps its tickets, but new tickets in it answer 422.',
  security,
  request: { params: idParams, body: json(updateCategoryBody) },
  responses: {
    200: { description: 'The edited category', ...json(ticketCategorySchema) },
    ...problemResponses(400, 401, 403, 404, 409),
  },
});

registry.registerPath({
  method: 'delete',
  path: `${ADMIN}/categories/{id}`,
  tags: adminTags,
  summary: 'Delete a helpdesk category with no tickets',
  description: 'A category with tickets answers 409 TICKET_CATEGORY_IN_USE; deactivate it instead.',
  security,
  request: { params: idParams },
  responses: { 204: { description: 'Deleted' }, ...problemResponses(400, 401, 403, 404, 409) },
});
