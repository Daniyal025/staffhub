import { z } from 'zod';
import { problemResponses, registry } from '../../openapi/registry';
import {
  forgotPasswordBody,
  passwordTokenInfo,
  resetPasswordBody,
} from './password-tokens.schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
const tags = ['Auth'];

registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/forgot-password',
  tags,
  summary: 'Email a password reset link',
  description:
    'Always answers 202 with an empty object, whether or not the account exists, so it cannot be used to find out who has an account.',
  request: { body: json(forgotPasswordBody) },
  responses: {
    202: { description: 'Accepted', ...json(z.object({})) },
    ...problemResponses(400, 429),
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/auth/password-tokens/{token}',
  tags,
  summary: 'Check an invite or reset link before showing the set-password form',
  request: { params: z.object({ token: z.string() }) },
  responses: {
    200: { description: 'The link is valid', ...json(passwordTokenInfo) },
    ...problemResponses(400),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/reset-password',
  tags,
  summary: 'Set a new password from an invite or reset link',
  description: 'Ends every session of the user. A link works once.',
  request: { body: json(resetPasswordBody) },
  responses: {
    204: { description: 'Password set' },
    ...problemResponses(400, 403),
  },
});
