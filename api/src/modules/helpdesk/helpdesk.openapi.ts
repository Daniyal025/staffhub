import { z } from 'zod';
import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import {
  createCategoryBody,
  attachmentUploadBody,
  createCommentBody,
  ticketAttachmentListSchema,
  ticketAttachmentSchema,
  ratingBody,
  ticketCommentListSchema,
  ticketCommentSchema,
  ticketEventListSchema,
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

const NOT_YOURS = 'Only its requester and admins can see a ticket; anyone else gets 404.';
const REQUESTER_ONLY =
  'Only the person who raised the ticket can do this: an admin who can see it gets 403.';

registry.registerPath({
  method: 'get',
  path: `${BASE}/tickets/{id}/comments`,
  tags,
  summary: 'The comments on a ticket, oldest first',
  description: `Internal notes are included for admins only. ${NOT_YOURS}`,
  security,
  request: { params: idParams },
  responses: {
    200: { description: 'The comments', ...json(ticketCommentListSchema) },
    ...problemResponses(400, 401, 404),
  },
});

registry.registerPath({
  method: 'post',
  path: `${BASE}/tickets/{id}/comments`,
  tags,
  summary: 'Comment on a ticket',
  description:
    'Only admins may add internal notes (403 otherwise). A closed ticket answers 409 ' +
    'TICKET_CLOSED. The requester hears about public comments by others, and the assignee ' +
    `about any comment by someone else. ${NOT_YOURS}`,
  security,
  request: { params: idParams, body: json(createCommentBody) },
  responses: {
    201: { description: 'The new comment', ...json(ticketCommentSchema) },
    ...problemResponses(400, 401, 403, 404, 409),
  },
});

registry.registerPath({
  method: 'get',
  path: `${BASE}/tickets/{id}/events`,
  tags,
  summary: 'The timeline of a ticket, oldest first',
  description: NOT_YOURS,
  security,
  request: { params: idParams },
  responses: {
    200: { description: 'The timeline', ...json(ticketEventListSchema) },
    ...problemResponses(400, 401, 404),
  },
});

for (const [action, summary, from] of [
  ['reopen', 'Reopen a resolved ticket', 'resolved'],
  ['close', 'Close a resolved ticket for good', 'resolved'],
] as const) {
  registry.registerPath({
    method: 'post',
    path: `${BASE}/tickets/{id}/${action}`,
    tags,
    summary,
    description: `Only from ${from} (409 TICKET_INVALID_TRANSITION otherwise). ${REQUESTER_ONLY}`,
    security,
    request: { params: idParams },
    responses: {
      200: { description: 'The ticket', ...json(ticketSchema) },
      ...problemResponses(400, 401, 403, 404, 409),
    },
  });
}

registry.registerPath({
  method: 'post',
  path: `${BASE}/tickets/{id}/rating`,
  tags,
  summary: 'Rate how a ticket was handled',
  description:
    'Once, when the ticket is resolved or closed (409 TICKET_ALREADY_RATED, or 409 ' +
    `TICKET_INVALID_TRANSITION before it is resolved). ${REQUESTER_ONLY}`,
  security,
  request: { params: idParams, body: json(ratingBody) },
  responses: {
    200: { description: 'The ticket', ...json(ticketSchema) },
    ...problemResponses(400, 401, 403, 404, 409),
  },
});

registry.registerPath({
  method: 'get',
  path: `${BASE}/tickets/{id}/attachments`,
  tags,
  summary: 'The files attached to a ticket, oldest first',
  description: `Each has a signed download link valid for 5 minutes. ${NOT_YOURS}`,
  security,
  request: { params: idParams },
  responses: {
    200: { description: 'The attachments', ...json(ticketAttachmentListSchema) },
    ...problemResponses(400, 401, 404),
  },
});

registry.registerPath({
  method: 'post',
  path: `${BASE}/tickets/{id}/attachments`,
  tags,
  summary: 'Attach a file to a ticket',
  description:
    'Send one file in the `file` field: PDF, Word, Excel, PowerPoint, PNG, JPEG or WebP, ' +
    'detected from its bytes (415 otherwise), at most 20 MB (1 MB in a demo workspace). A ' +
    'ticket holds at most 10 files (409 TICKET_ATTACHMENT_LIMIT) and a closed ticket none ' +
    '(409 TICKET_CLOSED). Files count toward the workspace storage quota (413 ' +
    `STORAGE_QUOTA_EXCEEDED). ${NOT_YOURS}`,
  security,
  request: {
    params: idParams,
    body: { required: true, content: { 'multipart/form-data': { schema: attachmentUploadBody } } },
  },
  responses: {
    201: { description: 'The new attachment', ...json(ticketAttachmentSchema) },
    ...problemResponses(400, 401, 404, 409, 413, 415),
  },
});
