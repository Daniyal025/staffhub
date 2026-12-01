import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Env } from './config/env';
import type { Clock } from './lib/clock';
import type { Logger } from './lib/logger';

/** Minimal database surface used by the app shell. Widened as features need more. */
export interface AppDb {
  ping(): Promise<void>;
}

export interface AppDeps {
  env: Env;
  db: AppDb;
  clock: Clock;
  logger: Logger;
}

/** Builds the Express application without listening, so tests can drive it directly. */
export function createApp(deps: AppDeps): Express {
  const { env, db, logger } = deps;
  const app = express();

  app.disable('x-powered-by');
  if (env.NODE_ENV === 'production') app.set('trust proxy', 1);

  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGINS, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(pinoHttp({ logger }));

  app.get('/health', async (_req, res) => {
    try {
      await db.ping();
      res.status(200).json({ status: 'ok', db: 'up' });
    } catch {
      res.status(503).json({ status: 'degraded', db: 'down' });
    }
  });

  return app;
}
