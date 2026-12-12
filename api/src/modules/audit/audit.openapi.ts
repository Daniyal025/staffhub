import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import { auditLogPageSchema, auditLogQuery } from './audit.schemas';

registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/audit-log',
  tags: ['Audit log (admin)'],
  summary: "The workspace's audit log, newest first",
  description:
    'Who changed what and when. Filter by entity type, actor and an inclusive range of UTC days. ' +
    'A deleted account shows as "Deleted user"; scheduled jobs have no actor.',
  security: bearerSecurity,
  request: { query: auditLogQuery },
  responses: {
    200: {
      description: 'A page of audit entries',
      content: { 'application/json': { schema: auditLogPageSchema } },
    },
    ...problemResponses(400, 401, 403),
  },
});
