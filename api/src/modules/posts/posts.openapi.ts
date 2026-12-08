import { z } from 'zod';
import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import {
  adminPostPageSchema,
  adminPostSchema,
  adminPostsQuery,
  coverUploadBody,
  createPostBody,
  postIdParams,
  publishPostBody,
  updatePostBody,
} from './posts.schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
const adminTags = ['Posts (admin)'];
const security = bearerSecurity;
const ADMIN = '/api/v1/admin/posts';

registry.registerPath({
  method: 'get',
  path: ADMIN,
  tags: adminTags,
  summary: 'Every post of the workspace, newest first',
  description:
    '`status=published` lists posts live now; `status=scheduled` lists published posts whose time has not come. `q` searches title, summary and body by word prefix.',
  security,
  request: { query: adminPostsQuery },
  responses: {
    200: { description: 'A page of posts', ...json(adminPostPageSchema) },
    ...problemResponses(400, 401, 403),
  },
});

registry.registerPath({
  method: 'post',
  path: ADMIN,
  tags: adminTags,
  summary: 'Create a post as a draft',
  description:
    '`requiresAck` is for announcements only. An unknown department answers 422 VALIDATION_FAILED.',
  security,
  request: { body: { content: { 'application/json': { schema: createPostBody } } } },
  responses: {
    201: { description: 'The new draft', ...json(adminPostSchema) },
    ...problemResponses(400, 401, 403, 422),
  },
});

registry.registerPath({
  method: 'get',
  path: `${ADMIN}/{id}`,
  tags: adminTags,
  summary: 'One post, in any status',
  security,
  request: { params: postIdParams },
  responses: {
    200: { description: 'The post', ...json(adminPostSchema) },
    ...problemResponses(400, 401, 403, 404),
  },
});

registry.registerPath({
  method: 'patch',
  path: `${ADMIN}/{id}`,
  tags: adminTags,
  summary: 'Edit a post',
  description: 'The kind cannot change. `departmentId: null` makes the post visible to everyone.',
  security,
  request: {
    params: postIdParams,
    body: { content: { 'application/json': { schema: updatePostBody } } },
  },
  responses: {
    200: { description: 'The edited post', ...json(adminPostSchema) },
    ...problemResponses(400, 401, 403, 404, 422),
  },
});

registry.registerPath({
  method: 'delete',
  path: `${ADMIN}/{id}`,
  tags: adminTags,
  summary: 'Delete a post with its acknowledgements and cover',
  security,
  request: { params: postIdParams },
  responses: { 204: { description: 'Deleted' }, ...problemResponses(400, 401, 403, 404) },
});

registry.registerPath({
  method: 'post',
  path: `${ADMIN}/{id}/publish`,
  tags: adminTags,
  summary: 'Publish a draft now or at a later time',
  description:
    'A time in the past or more than 365 days ahead answers 422. A post that is not a draft answers 409 POST_INVALID_TRANSITION. An announcement that goes live now notifies its audience once.',
  security,
  request: {
    params: postIdParams,
    body: { required: false, content: { 'application/json': { schema: publishPostBody } } },
  },
  responses: {
    200: { description: 'The published post', ...json(adminPostSchema) },
    ...problemResponses(400, 401, 403, 404, 409, 422),
  },
});

registry.registerPath({
  method: 'post',
  path: `${ADMIN}/{id}/unpublish`,
  tags: adminTags,
  summary: 'Return a published or archived post to draft',
  description:
    'Also cancels a schedule. Notifications already sent stay sent and are not repeated.',
  security,
  request: { params: postIdParams },
  responses: {
    200: { description: 'The draft', ...json(adminPostSchema) },
    ...problemResponses(400, 401, 403, 404, 409),
  },
});

registry.registerPath({
  method: 'post',
  path: `${ADMIN}/{id}/archive`,
  tags: adminTags,
  summary: 'Archive a published post',
  security,
  request: { params: postIdParams },
  responses: {
    200: { description: 'The archived post', ...json(adminPostSchema) },
    ...problemResponses(400, 401, 403, 404, 409),
  },
});

registry.registerPath({
  method: 'put',
  path: `${ADMIN}/{id}/cover`,
  tags: adminTags,
  summary: "Upload a post's cover image",
  description:
    'Send one PNG, JPEG or WebP image of at most 2 MB (1 MB in a demo workspace) in the `cover` field. The type is detected from the file bytes, not the name. Replaces any existing cover.',
  security,
  request: {
    params: postIdParams,
    body: { required: true, content: { 'multipart/form-data': { schema: coverUploadBody } } },
  },
  responses: {
    200: { description: 'The post with its new cover', ...json(adminPostSchema) },
    ...problemResponses(400, 401, 403, 404, 413, 415),
  },
});

registry.registerPath({
  method: 'delete',
  path: `${ADMIN}/{id}/cover`,
  tags: adminTags,
  summary: "Remove a post's cover image",
  description: 'Having no cover already is fine.',
  security,
  request: { params: postIdParams },
  responses: { 204: { description: 'Removed' }, ...problemResponses(400, 401, 403, 404) },
});
