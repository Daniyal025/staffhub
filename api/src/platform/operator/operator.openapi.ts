import { z } from 'zod';
import { operatorSecurity, problemResponses, registry } from '../../openapi/registry';
import { operatorLoginBody, operatorProfile, operatorSession } from './operator.schemas';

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
