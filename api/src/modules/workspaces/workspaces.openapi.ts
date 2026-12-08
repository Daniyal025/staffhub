import { z } from 'zod';
import { problemResponses, registry } from '../../openapi/registry';
import { findWorkspacesBody, workspaceParams, workspaceSchema } from './workspaces.schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
const tags = ['Workspaces'];

registry.registerPath({
  method: 'get',
  path: '/api/v1/workspaces/{slug}',
  tags,
  summary: 'Look up a workspace by name before signing in',
  description:
    'Case-insensitive. A workspace that does not exist, is not yet verified or is being deleted answers 404 WORKSPACE_NOT_FOUND; a suspended one answers 403 WORKSPACE_SUSPENDED.',
  request: { params: workspaceParams },
  responses: {
    200: { description: 'The workspace', ...json(workspaceSchema) },
    ...problemResponses(400, 403, 404, 429),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/workspaces/find',
  tags,
  summary: 'Email a list of your workspaces',
  description:
    'Emails a link to every active workspace where the address has an active account, at most once per address every 5 minutes. Always answers 202 with an empty object, whether or not the address has an account.',
  request: { body: json(findWorkspacesBody) },
  responses: {
    202: { description: 'Accepted', ...json(z.object({})) },
    ...problemResponses(400, 429),
  },
});
