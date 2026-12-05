import { Router } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import type { Mailer } from '../../lib/mailer';
import { createLoginRateLimiters } from '../../middleware/rate-limit';
import { validate } from '../../middleware/validate';
import {
  forgotPasswordBody,
  resetPasswordBody,
  type ForgotPasswordBody,
  type ResetPasswordBody,
} from './password-tokens.schemas';
import { createPasswordTokenService } from './password-tokens.service';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  mailer: Mailer;
}

export function createPasswordTokensRouter({ env, db, clock, mailer }: Deps): Router {
  const service = createPasswordTokenService({ db, clock, env, mailer });
  const router = Router();

  router.post(
    '/forgot-password',
    ...createLoginRateLimiters(env),
    validate({ body: forgotPasswordBody }),
    async (req, res) => {
      const { workspace, email } = req.body as ForgotPasswordBody;
      await service.requestReset(workspace, email);
      res.status(202).json({});
    },
  );

  // The token is never schema-validated: any string that is not a live token is simply invalid.
  router.get('/password-tokens/:token', async (req, res) => {
    res.json(await service.inspect(req.params.token));
  });

  router.post('/reset-password', validate({ body: resetPasswordBody }), async (req, res) => {
    const { token, newPassword } = req.body as ResetPasswordBody;
    await service.complete(token, newPassword, { ip: req.ip ?? null });
    res.status(204).end();
  });

  return router;
}
