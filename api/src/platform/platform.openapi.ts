import { z } from 'zod';
import { problemResponses, registry } from '../openapi/registry';

const availabilitySchema = z
  .object({
    workspace: z.string().meta({ description: 'The name as judged: trimmed and lower-cased' }),
    available: z.boolean(),
    reason: z.enum(['invalid', 'reserved', 'taken']).nullable(),
  })
  .meta({ id: 'WorkspaceAvailability' });

registry.registerPath({
  method: 'get',
  path: '/api/v1/signup/workspace-availability',
  tags: ['Sign-up'],
  summary: 'Check whether a workspace name is free',
  description:
    'Always answers 200. A malformed, reserved or taken name comes back as available: false with a reason. A workspace in any status counts as taken.',
  request: { query: z.object({ workspace: z.string().optional() }) },
  responses: {
    200: {
      description: 'The verdict',
      content: { 'application/json': { schema: availabilitySchema } },
    },
    ...problemResponses(429),
  },
});
