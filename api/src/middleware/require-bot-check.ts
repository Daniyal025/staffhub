import type { RequestHandler } from 'express';
import { z } from 'zod';
import type { BotCheck } from '../lib/bot-check';
import { AppError } from '../lib/errors';

const tokenSchema = z.string().min(1).max(2048);

/** Answers 403 BOT_CHECK_FAILED unless body.turnstileToken passes the bot check. */
export function requireBotCheck(botCheck: BotCheck): RequestHandler {
  return async (req, _res, next) => {
    try {
      const body: unknown = req.body;
      const raw =
        typeof body === 'object' && body !== null
          ? (body as Record<string, unknown>).turnstileToken
          : undefined;
      const token = tokenSchema.safeParse(raw);
      if (!token.success || !(await botCheck.verify(token.data, req.ip))) {
        throw new AppError(403, 'BOT_CHECK_FAILED', 'The bot check failed; try again');
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
