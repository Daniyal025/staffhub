import { z } from 'zod';
import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import {
  deletionCancelledSchema,
  deletionRequestBody,
  deletionScheduleSchema,
  logoUploadBody,
  organizationSchema,
  transferOwnershipBody,
} from './organization.schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
const security = bearerSecurity;

registry.registerPath({
  method: 'get',
  path: '/api/v1/organization',
  tags: ['Organization'],
  summary: 'Get your organisation',
  security,
  responses: {
    200: { description: 'The organisation you are signed in to', ...json(organizationSchema) },
    ...problemResponses(401),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/organization/transfer-ownership',
  tags: ['Admin: Organization'],
  summary: 'Transfer ownership to another admin',
  description:
    'Owner only. The target must be an active admin of the same organisation. The target becomes the owner and you become an admin.',
  security,
  request: { body: json(transferOwnershipBody) },
  responses: {
    204: { description: 'Ownership transferred' },
    ...problemResponses(400, 401, 403, 404, 422),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/organization/deletion',
  tags: ['Admin: Organization'],
  summary: 'Schedule deletion of the workspace',
  description:
    'Owner only. Re-enter your password and type the workspace name. The workspace closes to everyone but you, and it and all its files are deleted after 7 days unless you cancel. Asking again keeps the first schedule. A demo workspace cannot be deleted (403 SANDBOX_NOT_DELETABLE); a wrong password is 400 PASSWORD_INCORRECT; a wrong name is 422 CONFIRMATION_MISMATCH.',
  security,
  request: { body: json(deletionRequestBody) },
  responses: {
    200: { description: 'Deletion is scheduled', ...json(deletionScheduleSchema) },
    ...problemResponses(400, 401, 403, 409, 422),
  },
});

registry.registerPath({
  method: 'delete',
  path: '/api/v1/admin/organization/deletion',
  tags: ['Admin: Organization'],
  summary: 'Cancel a scheduled workspace deletion',
  description:
    'Owner only. The workspace opens to everyone again. 409 WORKSPACE_NOT_PENDING_DELETION when no deletion is scheduled.',
  security,
  responses: {
    200: { description: 'Deletion is cancelled', ...json(deletionCancelledSchema) },
    ...problemResponses(401, 403, 409),
  },
});

registry.registerPath({
  method: 'put',
  path: '/api/v1/admin/organization/logo',
  tags: ['Organization (owner)'],
  summary: 'Set the workspace logo',
  description:
    'Owner only. Send one PNG, JPEG or WebP image of at most 2 MB (1 MB in a demo workspace) in the `logo` field. The type is detected from the file bytes. Replaces any existing logo; logos do not count towards the storage quota.',
  security,
  request: {
    body: { required: true, content: { 'multipart/form-data': { schema: logoUploadBody } } },
  },
  responses: {
    200: { description: 'The organisation with its new logo link', ...json(organizationSchema) },
    ...problemResponses(400, 401, 403, 413, 415),
  },
});

registry.registerPath({
  method: 'delete',
  path: '/api/v1/admin/organization/logo',
  tags: ['Organization (owner)'],
  summary: 'Remove the workspace logo',
  description: 'Owner only. Succeeds even when no logo is set.',
  security,
  responses: {
    200: { description: 'The organisation without a logo', ...json(organizationSchema) },
    ...problemResponses(401, 403),
  },
});
