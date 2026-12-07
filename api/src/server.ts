import 'dotenv/config';
import { createApp } from './app';
import { loadEnv } from './config/env';
import { createDb } from './db/db';
import { systemClock } from './lib/clock';
import { createLogger } from './lib/logger';
import { createLocalStorage } from './lib/local-storage';
import { createConsoleMailer } from './lib/mailer';
import { createEmailDispatcher } from './platform/email-dispatcher';
import { createPlatformDb } from './platform/platform-db';

const env = loadEnv(process.env);
const logger = createLogger(env);

const onIdleError = (err: Error): void => {
  logger.warn({ err }, 'Idle database connection dropped');
};
const db = createDb(env.DATABASE_URL, { onIdleError });
const platform = createPlatformDb(env.PLATFORM_DATABASE_URL, { onIdleError });

const files = { dir: env.UPLOADS_DIR, secret: env.FILES_SIGNING_SECRET };
const app = createApp({
  env,
  db,
  clock: systemClock,
  logger,
  storage: createLocalStorage({ ...files, publicBaseUrl: env.PUBLIC_API_URL }),
  files,
});
const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, 'StaffHub API listening');
});

const dispatcher = createEmailDispatcher({
  platform,
  mailer: createConsoleMailer(logger, { logFullText: env.MAIL_LOG_FULL_TEXT }),
  clock: systemClock,
  logger,
  env,
});
dispatcher.start();

function shutdown(signal: string): void {
  logger.info({ signal }, 'Shutting down');
  server.close(() => {
    void dispatcher
      .stop()
      .then(() => Promise.all([db.close(), platform.close()]))
      .then(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  shutdown('SIGINT');
});
