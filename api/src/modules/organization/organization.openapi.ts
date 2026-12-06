import { z } from 'zod';
import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import { organizationSchema, transferOwnershipBody } from './organization.schemas';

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
