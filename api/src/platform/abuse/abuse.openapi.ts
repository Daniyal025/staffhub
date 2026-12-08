import { z } from 'zod';
import { operatorSecurity, problemResponses, registry } from '../../openapi/registry';
import {
  abuseReport,
  abuseReportBody,
  abuseReportIdParams,
  abuseReportListQuery,
  abuseReportPage,
  abuseReportReceived,
  resolveAbuseReportBody,
} from './abuse.schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });

registry.registerPath({
  method: 'post',
  path: '/api/v1/abuse-reports',
  tags: ['Abuse reports'],
  summary: 'Report a workspace',
  description:
    'Open to anyone. Checks the Turnstile token first (403 BOT_CHECK_FAILED), then allows 5 reports per IP per hour (429 RATE_LIMITED), then the body. Answers 202 whether or not the named workspace exists. The reporter IP is not stored.',
  request: { body: json(abuseReportBody) },
  responses: {
    202: { description: 'Report received', ...json(abuseReportReceived) },
    ...problemResponses(400, 403, 429),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/operator/abuse-reports',
  tags: ['Operator'],
  security: operatorSecurity,
  summary: 'List abuse reports',
  description: 'Newest first; filter with status (open, resolved or dismissed).',
  request: { query: abuseReportListQuery },
  responses: {
    200: { description: 'A page of reports', ...json(abuseReportPage) },
    ...problemResponses(400, 401),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/operator/abuse-reports/{id}/resolve',
  tags: ['Operator'],
  security: operatorSecurity,
  summary: 'Close an abuse report',
  description:
    'Marks an open report resolved or dismissed, with an optional note. A report that is already closed answers 409 WORKSPACE_STATE_CONFLICT. Recorded in the audit log. Suspending the workspace is a separate action.',
  request: { params: abuseReportIdParams, body: json(resolveAbuseReportBody) },
  responses: {
    200: { description: 'The closed report', ...json(abuseReport) },
    ...problemResponses(400, 401, 404, 409),
  },
});
