import { Router } from 'express';
import type { Env } from '../../config/env';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import { createOperatorLoginRateLimiters } from '../../middleware/rate-limit';
import { validate } from '../../middleware/validate';
import type { PlatformDb } from '../platform-db';
import { createOperatorAuthService, type createRequireOperator } from './operator-auth';
import { operatorLoginBody, type OperatorLoginBody } from './operator.schemas';

/** Operator sign-in, mounted at /api/v1/operator/auth when OPERATOR_JWT_SECRET is set. */
export function createOperatorAuthRouter(deps: {
  env: Env;
  platform: PlatformDb;
  clock: Clock;
  requireOperator: ReturnType<typeof createRequireOperator>;
}): Router {
  const auth = createOperatorAuthService(deps);
  const router = Router();

  router.post(
    '/login',
    ...createOperatorLoginRateLimiters(),
    validate({ body: operatorLoginBody }),
    async (req, res) => {
      res.json(await auth.login(req.body as OperatorLoginBody, req.ip ?? null));
    },
  );

  router.get('/me', deps.requireOperator, async (req, res) => {
    if (!req.operator) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue');
    res.json(await auth.me(req.operator.id));
  });

  return router;
}
