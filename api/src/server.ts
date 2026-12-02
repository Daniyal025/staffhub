import 'dotenv/config';
import { createApp } from './app';
import { loadEnv } from './config/env';
import { createDb } from './db/db';
import { systemClock } from './lib/clock';
import { createLogger } from './lib/logger';
import { createConsoleMailer } from './lib/mailer';

const env = loadEnv(process.env);
const logger = createLogger(env);

const db = createDb(env.DATABASE_URL, {
  onIdleError: (err) => {
    logger.warn({ err }, 'Idle database connection dropped');
  },
});

const app = createApp({ env, db, clock: systemClock, logger, mailer: createConsoleMailer(logger) });
const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, 'StaffHub API listening');
});

function shutdown(signal: string): void {
  logger.info({ signal }, 'Shutting down');
  server.close(() => {
    void db.close().then(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  shutdown('SIGINT');
});
