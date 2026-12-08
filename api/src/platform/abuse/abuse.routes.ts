import { Router, type RequestHandler } from 'express';
import type { BotCheck } from '../../lib/bot-check';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import { createAbuseReportIpRateLimiter } from '../../middleware/rate-limit';
import { requireBotCheck } from '../../middleware/require-bot-check';
import { validate } from '../../middleware/validate';
import type { PlatformDb } from '../platform-db';
import {
  abuseReportBody,
  abuseReportIdParams,
  abuseReportListQuery,
  resolveAbuseReportBody,
  type AbuseReportBody,
  type AbuseReportListQuery,
  type ResolveAbuseReportBody,
} from './abuse.schemas';
import { createAbuseService } from './abuse.service';

/** The public report form, mounted at /api/v1/abuse-reports. */
export function createAbuseReportRouter(deps: {
  platform: PlatformDb;
  clock: Clock;
  botCheck: BotCheck;
}): Router {
  const service = createAbuseService(deps);
  const router = Router();
  // The bot check comes first, so only reports from people count against the IP limit.
  router.post(
    '/',
    requireBotCheck(deps.botCheck),
    createAbuseReportIpRateLimiter(),
    validate({ body: abuseReportBody }),
    async (req, res) => {
      const { turnstileToken: _token, ...input } = req.body as AbuseReportBody;
      await service.submit(input);
      res.status(202).json({ received: true });
    },
  );
  return router;
}

/** The operator's report queue, mounted at /api/v1/operator/abuse-reports. */
export function createOperatorAbuseRouter(deps: {
  platform: PlatformDb;
  clock: Clock;
  requireOperator: RequestHandler;
}): Router {
  const service = createAbuseService(deps);
  const router = Router();
  router.use(deps.requireOperator);

  router.get('/', validate({ query: abuseReportListQuery }), async (req, res) => {
    const { status, page, pageSize } = req.validatedQuery as AbuseReportListQuery;
    res.json(await service.list(status, { page, pageSize }));
  });

  router.post(
    '/:id/resolve',
    validate({ params: abuseReportIdParams, body: resolveAbuseReportBody }),
    async (req, res) => {
      if (!req.operator) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue');
      const { id } = req.params as { id: string };
      res.json(
        await service.resolve(
          { operatorId: req.operator.id, ip: req.ip ?? null },
          id,
          req.body as ResolveAbuseReportBody,
        ),
      );
    },
  );
  return router;
}
