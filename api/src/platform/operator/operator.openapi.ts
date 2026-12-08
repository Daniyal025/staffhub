import { z } from 'zod';
import { operatorSecurity, problemResponses, registry } from '../../openapi/registry';
import { pageQuery } from '../../lib/pagination';
import {
  auditLogPage,
  operatorLoginBody,
  operatorOverview,
  operatorProfile,
  operatorSession,
  operatorWorkspace,
  operatorWorkspaceDetail,
  operatorWorkspacePage,
  suspendBody,
  workspaceIdParams,
  workspaceListQuery,
} from './operator.schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });

registry.registerPath({
  method: 'post',
  path: '/api/v1/operator/auth/login',
  tags: ['Operator'],
  summary: 'Sign in as a platform operator',
  description:
    'Needs the email, the password and a current 6-digit code from the authenticator app. Each code works once: a replay, or a second sign-in racing with the same code, fails. Every failure answers 401 INVALID_CREDENTIALS. Answers with a 30-minute operator token and no refresh token. Limited to 5 attempts per 15 minutes per IP and per email. Present only when the deployment sets OPERATOR_JWT_SECRET.',
  request: { body: json(operatorLoginBody) },
  responses: {
    200: { description: 'Signed in', ...json(operatorSession) },
    ...problemResponses(400, 401, 429),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/operator/auth/me',
  tags: ['Operator'],
  summary: 'The signed-in operator',
  description:
    'Needs an operator token; a workspace token answers 401 UNAUTHENTICATED, as does the token of a deactivated operator.',
  security: operatorSecurity,
  responses: {
    200: { description: 'The operator', ...json(operatorProfile) },
    ...problemResponses(401),
  },
});

function operatorPath(config: Parameters<typeof registry.registerPath>[0]): void {
  registry.registerPath({ tags: ['Operator'], security: operatorSecurity, ...config });
}

operatorPath({
  method: 'get',
  path: '/api/v1/operator/overview',
  summary: 'Counts across the deployment',
  description:
    'Workspaces by status (sandboxes excluded), live sandboxes against SANDBOX_MAX_LIVE, mail sent since UTC midnight against MAIL_DAILY_CAP_GLOBAL, queued mail, and open abuse reports.',
  responses: {
    200: { description: 'The counts', ...json(operatorOverview) },
    ...problemResponses(401),
  },
});

operatorPath({
  method: 'get',
  path: '/api/v1/operator/workspaces',
  summary: 'List workspaces',
  description:
    'Newest first. q matches the slug or the name, ignoring case. Sandboxes are left out unless includeSandboxes=true. Metadata only: no member names or emails.',
  request: { query: workspaceListQuery },
  responses: {
    200: { description: 'A page of workspaces', ...json(operatorWorkspacePage) },
    ...problemResponses(400, 401),
  },
});

operatorPath({
  method: 'get',
  path: '/api/v1/operator/workspaces/{id}',
  summary: 'One workspace, with storage used',
  request: { params: workspaceIdParams },
  responses: {
    200: { description: 'The workspace', ...json(operatorWorkspaceDetail) },
    ...problemResponses(400, 401, 404),
  },
});

operatorPath({
  method: 'post',
  path: '/api/v1/operator/workspaces/{id}/suspend',
  summary: 'Suspend an active workspace',
  description:
    'Only an active workspace can be suspended; any other status answers 409 WORKSPACE_STATE_CONFLICT. Its members can no longer sign in or use their sessions (403 WORKSPACE_SUSPENDED) and its mail is held back. Recorded in the audit log with the reason.',
  request: { params: workspaceIdParams, body: json(suspendBody) },
  responses: {
    200: { description: 'Suspended', ...json(operatorWorkspace) },
    ...problemResponses(400, 401, 404, 409),
  },
});

operatorPath({
  method: 'post',
  path: '/api/v1/operator/workspaces/{id}/reactivate',
  summary: 'Reactivate a suspended workspace',
  description:
    'Only a suspended workspace can be reactivated; any other status answers 409 WORKSPACE_STATE_CONFLICT. Existing sessions work again. Recorded in the audit log.',
  request: { params: workspaceIdParams },
  responses: {
    200: { description: 'Active again', ...json(operatorWorkspace) },
    ...problemResponses(400, 401, 404, 409),
  },
});

operatorPath({
  method: 'get',
  path: '/api/v1/operator/audit-log',
  summary: 'The platform audit log',
  description:
    'Newest first: operator sign-ins, suspensions, reactivations, abuse-report decisions and clean-up purges. Reads are not recorded.',
  request: { query: pageQuery },
  responses: {
    200: { description: 'A page of entries', ...json(auditLogPage) },
    ...problemResponses(400, 401),
  },
});
