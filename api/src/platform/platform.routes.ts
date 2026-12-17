import { Router, type Request } from 'express';
import type { Env } from '../config/env';
import type { Db } from '../db/db';
import type { BotCheck } from '../lib/bot-check';
import type { Clock } from '../lib/clock';
import type { Logger } from '../lib/logger';
import type { FileStorage } from '../lib/storage';
import {
  createLoginIpRateLimiter,
  createLoginRateLimiters,
  createSandboxIpRateLimiter,
  createSignupIpRateLimiter,
} from '../middleware/rate-limit';
import { requireBotCheck } from '../middleware/require-bot-check';
import { validate } from '../middleware/validate';
import { sessionBody, webSessionBody } from '../modules/auth/auth.routes';
import { createAuthService } from '../modules/auth/auth.service';
import { createPasswordTokenService } from '../modules/password-tokens/password-tokens.service';
import { createAbuseReportRouter, createOperatorAbuseRouter } from './abuse/abuse.routes';
import { seedWorkspace } from './demo-data/seed-workspace';
import { createRequireOperator } from './operator/operator-auth';
import { createOperatorAuthRouter } from './operator/operator-auth.routes';
import { createConsoleRouter } from './operator/console.routes';
import type { PlatformDb } from './platform-db';
import { createSandboxService, randomSandboxSlug } from './sandboxes/sandboxes.service';
import { checkWorkspaceAvailability } from './signup/availability';
import {
  resendVerificationBody,
  signupBody,
  verifyEmailBody,
  type ResendVerificationBody,
  type SignupBody,
  type VerifyEmailBody,
} from './signup/signup.schemas';
import { createSignupService } from './signup/signup.service';

export interface PlatformRouterDeps {
  env: Env;
  db: Db;
  platform: PlatformDb;
  clock: Clock;
  logger: Logger;
  botCheck: BotCheck;
  storage: FileStorage;
}

const userAgent = (req: Request): string | undefined => req.get('user-agent')?.slice(0, 300);

/**
 * Public routes that act across organisations (sign-up, sandboxes), mounted at /api/v1. They run on the
 * platform pool, so app.ts takes this router as a dependency instead of importing platform code.
 */
export function createPlatformRouter(deps: PlatformRouterDeps): Router {
  const { env, db, platform, clock, logger, botCheck, storage } = deps;
  const auth = createAuthService({ db, clock, env, storage });
  const signup = createSignupService({
    env,
    db,
    platform,
    clock,
    logger,
    auth,
    passwordTokens: createPasswordTokenService({ db, clock, env }),
  });
  const sandboxes = createSandboxService({
    env,
    db,
    platform,
    clock,
    logger,
    auth,
    seed: seedWorkspace,
    randomSlug: randomSandboxSlug,
    storage,
  });
  const router = Router();

  // Always 200: a malformed name is an answer ("invalid"), not a bad request.
  router.get('/signup/workspace-availability', createLoginIpRateLimiter(env), async (req, res) => {
    res.json(await checkWorkspaceAvailability(platform, req.query.workspace));
  });

  router.post(
    '/signup',
    createSignupIpRateLimiter(env),
    requireBotCheck(botCheck),
    validate({ body: signupBody }),
    async (req, res) => {
      const { turnstileToken: _turnstileToken, ...input } = req.body as SignupBody;
      res.status(202).json(await signup.signup(input, { ip: req.ip ?? null }));
    },
  );

  // The verification link is opened in a browser, so the refresh token always goes in the cookie.
  // Every attempt costs a password verification, so it is limited per IP like login.
  router.post(
    '/signup/verify',
    createLoginIpRateLimiter(env),
    validate({ body: verifyEmailBody }),
    async (req, res) => {
      const { token, password } = req.body as VerifyEmailBody;
      const session = await signup.verify(token, password, userAgent(req));
      res.status(200).json(webSessionBody(res, env, session));
    },
  );

  // Each resend queues mail, so it passes the bot check too, after the limits as sign-up does.
  router.post(
    '/signup/resend',
    ...createLoginRateLimiters(env),
    requireBotCheck(botCheck),
    validate({ body: resendVerificationBody }),
    async (req, res) => {
      const { workspace, email } = req.body as ResendVerificationBody;
      await signup.resend(workspace, email);
      res.status(202).json({});
    },
  );

  // The body carries nothing but the bot-check token, which requireBotCheck has already judged.
  router.post(
    '/sandboxes',
    createSandboxIpRateLimiter(env),
    requireBotCheck(botCheck),
    async (req, res) => {
      const ua = userAgent(req);
      const { workspace, ...session } = await sandboxes.create({
        ip: req.ip ?? null,
        ...(ua && { userAgent: ua }),
      });
      res.status(201).json({ ...sessionBody(req, res, env, session), workspace });
    },
  );

  router.use('/abuse-reports', createAbuseReportRouter({ platform, clock, botCheck }));

  // Operator routes exist only when the deployment has an operator secret.
  if (env.OPERATOR_JWT_SECRET) {
    const requireOperator = createRequireOperator({ env, platform, clock });
    router.use(
      '/operator/auth',
      createOperatorAuthRouter({ env, platform, clock, requireOperator }),
    );
    router.use(
      '/operator/abuse-reports',
      createOperatorAbuseRouter({ platform, clock, requireOperator }),
    );
    router.use(
      '/operator',
      createConsoleRouter({ env, platform, storage, clock, requireOperator }),
    );
  }

  return router;
}
