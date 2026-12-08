import { Router, type Request } from 'express';
import type { Env } from '../../config/env';
import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import type { FileStorage } from '../../lib/storage';
import { authOf, createRequireAuth } from '../../middleware/auth';
import { createUserRateLimiter } from '../../middleware/rate-limit';
import { validate } from '../../middleware/validate';
import { sessionBody } from '../auth/auth.routes';
import { createAuthService } from '../auth/auth.service';
import { sandboxPersonaBody, type SandboxPersonaBody } from './sandbox.schemas';
import { createPersonaService } from './sandbox.service';

interface Deps {
  env: Env;
  db: Db;
  clock: Clock;
  storage: FileStorage;
}

const userAgent = (req: Request): string | undefined => req.get('user-agent')?.slice(0, 300);

/** Routes for a signed-in user of a demo workspace, under /api/v1/sandbox. */
export function createSandboxRouter({ env, db, clock, storage }: Deps): Router {
  const service = createPersonaService({
    db,
    clock,
    auth: createAuthService({ db, clock, env, storage }),
  });
  const router = Router();
  router.use(createRequireAuth({ db, clock, env }));

  // Each switch starts a session, so it is limited per user like a password check.
  router.post(
    '/persona',
    createUserRateLimiter(env),
    validate({ body: sandboxPersonaBody }),
    async (req, res) => {
      const { persona } = req.body as SandboxPersonaBody;
      const caller = authOf(req);
      const result = await service.switchPersona(caller, persona, userAgent(req));
      res.status(200).json(sessionBody(req, res, env, result));
    },
  );

  return router;
}
