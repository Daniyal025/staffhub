import { z } from 'zod';
import { directoryProfileSchema } from '../directory/directory.schemas';
import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import {
  avatarResponseSchema,
  avatarUploadBody,
  deleteAccountBody,
  updateProfileBody,
} from './me.schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
const security = bearerSecurity;
const tags = ['Me'];

registry.registerPath({
  method: 'patch',
  path: '/api/v1/me/profile',
  tags,
  summary: 'Update your own contact details',
  description:
    'Only phone, extension and location can be changed. Omitted fields are kept; null or an empty string clears one.',
  security,
  request: { body: json(updateProfileBody) },
  responses: {
    200: { description: 'Your updated profile', ...json(directoryProfileSchema) },
    ...problemResponses(400, 401),
  },
});

registry.registerPath({
  method: 'put',
  path: '/api/v1/me/avatar',
  tags,
  summary: 'Upload your avatar',
  description:
    'Send one PNG, JPEG or WebP image of at most 2 MB (1 MB in a demo workspace) in the `avatar` field. The type is detected from the file bytes, not the name. Replaces any existing avatar.',
  security,
  request: {
    body: {
      required: true,
      content: { 'multipart/form-data': { schema: avatarUploadBody } },
    },
  },
  responses: {
    200: { description: 'The new avatar link', ...json(avatarResponseSchema) },
    ...problemResponses(400, 401, 413, 415),
  },
});

registry.registerPath({
  method: 'delete',
  path: '/api/v1/me/avatar',
  tags,
  summary: 'Remove your avatar',
  description: 'Succeeds even when you have no avatar.',
  security,
  responses: {
    204: { description: 'Removed' },
    ...problemResponses(401),
  },
});

registry.registerPath({
  method: 'delete',
  path: '/api/v1/me',
  tags,
  summary: 'Delete your own account',
  description:
    'Re-enter your password. Your name, email, contact details and avatar are removed and replaced with "Deleted user", every session ends and you can no longer sign in. Your organisation\'s records (tickets, leave, audit) stay, pointing at the deleted account. The owner must transfer ownership first (409 OWNER_MUST_TRANSFER).',
  security,
  request: { body: json(deleteAccountBody) },
  responses: {
    204: { description: 'The account is deleted' },
    ...problemResponses(400, 401, 409),
  },
});
