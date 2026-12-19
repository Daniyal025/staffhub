import { z } from 'zod';
import { sessionResponse } from '../modules/auth/auth.schemas';
import { clientType } from '../modules/auth/auth.openapi';
import { problemResponses, registry } from '../openapi/registry';
import { sandboxBody, sandboxSession } from './sandboxes/sandboxes.schemas';
import {
  resendVerificationBody,
  signupAccepted,
  signupBody,
  verifyEmailBody,
} from './signup/signup.schemas';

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

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });

registry.registerPath({
  method: 'post',
  path: '/api/v1/signup',
  tags: ['Sign-up'],
  summary: 'Create a workspace and its owner',
  description:
    'Checks the Turnstile token first (403 BOT_CHECK_FAILED), then the body. Creates the workspace in pending_verification with the owner and the template departments, and emails the owner a verification link valid for 24 hours. No session is issued until the link is used. A reserved or demo- name answers 422 WORKSPACE_RESERVED; a taken name 409 WORKSPACE_TAKEN; an email that already owns a workspace waiting for verification 409 SIGNUP_PENDING. Limited to SIGNUP_IP_LIMIT_PER_DAY sign-ups per IP (default 3) in 24 hours.',
  request: { body: json(signupBody) },
  responses: {
    202: { description: 'Workspace created; verification email queued', ...json(signupAccepted) },
    ...problemResponses(400, 403, 409, 422, 429),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/signup/verify',
  tags: ['Sign-up'],
  summary: 'Confirm the owner email, open the workspace and sign the owner in',
  description:
    'Needs the emailed token and the password chosen at sign-up. Spends the token, activates the workspace and answers with a session like login. The refresh token is always set as the staffhub_rt cookie. A used, expired, edited or unknown token, or a wrong password, answers 400 VERIFICATION_TOKEN_INVALID and changes nothing: after a wrong password the same link still works. Limited per IP like login.',
  request: { body: json(verifyEmailBody) },
  responses: {
    200: { description: 'Signed in', ...json(sessionResponse) },
    ...problemResponses(400, 429),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/signup/resend',
  tags: ['Sign-up'],
  summary: 'Email a new verification link',
  description:
    'Checks the Turnstile token first (403 BOT_CHECK_FAILED), then the body. Otherwise always answers 202, so it never reveals workspaces or addresses. Only the owner of a workspace waiting for verification gets a link, at most once per 5 minutes and at most SIGNUP_VERIFY_MAILS_MAX links (default 5) in all, the sign-up mail included; the new link replaces the old one.',
  request: { body: json(resendVerificationBody) },
  responses: {
    202: { description: 'Accepted', ...json(z.object({})) },
    ...problemResponses(400, 403, 429),
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/sandboxes',
  tags: ['Sandboxes'],
  summary: 'Try a demo: create a seeded 24-hour workspace and sign in as its owner',
  description:
    'Checks the Turnstile token first (403 BOT_CHECK_FAILED). Creates a demo workspace named demo- and 8 random characters, with eight departments and about sixty people, and answers with a session like login for its owner plus the workspace. Web callers get the refresh token as the staffhub_rt cookie; a request sending X-Client-Type: mobile gets it in the body instead, as from sign-in. The workspace sends no mail and closes SANDBOX_TTL_HOURS (default 24) after creation; after that its sessions answer 403 WORKSPACE_EXPIRED. When SANDBOX_MAX_LIVE (default 200) sandboxes are live, answers 503 SANDBOX_CAPACITY. Limited to SANDBOX_IP_LIMIT_PER_HOUR (default 3) per IP per hour.',
  request: { headers: clientType, body: json(sandboxBody) },
  responses: {
    201: { description: 'Sandbox created and signed in', ...json(sandboxSession) },
    ...problemResponses(403, 429, 503),
  },
});
