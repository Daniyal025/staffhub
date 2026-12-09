import { z } from 'zod';
import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import {
  createCategoryBody,
  createTicketBody,
  idParams,
  ownTicketsQuery,
  queueQuery,
  updateTicketBody,
  ticketCategoryRefListSchema,
  ticketPageSchema,
  ticketSchema,
  ticketCategoryListSchema,
  ticketCategorySchema,
  updateCategoryBody,
} from './helpdesk.schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
const adminTags = ['Helpdesk (admin)'];
const tags = ['Helpdesk'];
const BASE = '/api/v1/helpdesk';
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

registry.registerPath({
  method: 'get',
  path: `${BASE}/categories`,
  tags,
  summary: 'The active helpdesk categories, by position',
  security,
  responses: {
    200: { description: 'The categories', ...json(ticketCategoryRefListSchema) },
    ...problemResponses(401),
  },
});

registry.registerPath({
  method: 'get',
  path: `${BASE}/tickets`,
  tags,
  summary: "The caller's own tickets, newest first",
  security,
  request: { query: ownTicketsQuery },
  responses: {
    200: { description: 'A page of tickets', ...json(ticketPageSchema) },
    ...problemResponses(400, 401),
  },
});

registry.registerPath({
  method: 'post',
  path: `${BASE}/tickets`,
  tags,
  summary: 'Raise a ticket',
  description:
    'The ticket gets the next HD number of the workspace and a due time from its priority. ' +
    'An unknown or inactive category answers 422 at categoryId.',
  security,
  request: { body: json(createTicketBody) },
  responses: {
    201: { description: 'The new ticket', ...json(ticketSchema) },
    ...problemResponses(400, 401, 422),
  },
});

registry.registerPath({
  method: 'get',
  path: `${BASE}/tickets/{id}`,
  tags,
  summary: 'One ticket',
  description: 'Only its requester and admins can see a ticket; anyone else gets 404.',
  security,
  request: { params: idParams },
  responses: {
    200: { description: 'The ticket', ...json(ticketSchema) },
    ...problemResponses(400, 401, 404),
  },
});

registry.registerPath({
  method: 'get',
  path: `${ADMIN}/tickets`,
  tags: adminTags,
  summary: 'The ticket queue',
  description:
    'Open and in-progress tickets come first by due time, then the rest newest first. ' +
    'q searches subjects and descriptions, or finds one ticket by its reference (HD-1042).',
  security,
  request: { query: queueQuery },
  responses: {
    200: { description: 'A page of tickets', ...json(ticketPageSchema) },
    ...problemResponses(400, 401, 403),
  },
});

registry.registerPath({
  method: 'patch',
  path: `${ADMIN}/tickets/{id}`,
  tags: adminTags,
  summary: 'Change a ticket’s status, priority, category or assignee',
  description:
    'Allowed status changes: open → in progress or resolved; in progress → open or resolved; ' +
    'resolved → open or closed; closed is final (409 TICKET_INVALID_TRANSITION). Each change is ' +
    'recorded on the ticket’s timeline. The requester hears about status changes and a new ' +
    'assignee about the assignment. The assignee must be an active admin (422 at assigneeId).',
  security,
  request: { params: idParams, body: json(updateTicketBody) },
  responses: {
    200: { description: 'The ticket', ...json(ticketSchema) },
    ...problemResponses(400, 401, 403, 404, 409, 422),
  },
});
