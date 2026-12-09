import 'dotenv/config';
import { createApp } from './app';
import { loadEnv } from './config/env';
import { createDb } from './db/db';
import { systemClock } from './lib/clock';
import { createAllowAllBotCheck, createTurnstileBotCheck } from './lib/bot-check';
import { createLogger } from './lib/logger';
import { createLocalStorage } from './lib/local-storage';
import { createConsoleMailer } from './lib/mailer';
import { createEmailDispatcher } from './platform/email-dispatcher';
import { createJobRunner } from './platform/lifecycle/job-runner';
import { createScheduledAnnouncementJobs } from './platform/scheduled-announcements';
import { createLifecycleJobs } from './platform/lifecycle/jobs';
import { createPlatformDb } from './platform/platform-db';
import { createPlatformRouter } from './platform/platform.routes';

const env = loadEnv(process.env);
const logger = createLogger(env);

const onIdleError = (err: Error): void => {
  logger.warn({ err }, 'Idle database connection dropped');
};
const db = createDb(env.DATABASE_URL, { onIdleError });
const platform = createPlatformDb(env.PLATFORM_DATABASE_URL, { onIdleError });

const botCheck = env.TURNSTILE_SECRET_KEY
  ? createTurnstileBotCheck({ secret: env.TURNSTILE_SECRET_KEY, logger })
  : createAllowAllBotCheck(logger);

const files = { dir: env.UPLOADS_DIR, secret: env.FILES_SIGNING_SECRET };
const storage = createLocalStorage({ ...files, publicBaseUrl: env.PUBLIC_API_URL });
const app = createApp({
  env,
  db,
  clock: systemClock,
  logger,
  storage,
  files,
  platformRouter: createPlatformRouter({
    env,
    db,
    platform,
    clock: systemClock,
    logger,
    botCheck,
    storage,
  }),
});
const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, 'StaffHub API listening');
});

// The console mailer is the only transport so far, in every environment; a real one arrives with
// deployment. Until then a production start says so loudly rather than refusing to run.
if (env.NODE_ENV === 'production') {
  logger.warn(
    'No real mail transport is configured yet: queued mail is written to the log, not delivered',
  );
}
const dispatcher = createEmailDispatcher({
  platform,
  mailer: createConsoleMailer(logger, { logFullText: env.MAIL_LOG_FULL_TEXT }),
  clock: systemClock,
  logger,
  env,
});
dispatcher.start();

const lifecycle = env.LIFECYCLE_JOBS_ENABLED
  ? createJobRunner({
      clock: systemClock,
      logger,
      intervalMs: env.LIFECYCLE_JOB_INTERVAL_MS,
      jobs: createLifecycleJobs({ platform, storage, logger, env }),
    })
  : null;
lifecycle?.start();

const announcements = env.LIFECYCLE_JOBS_ENABLED
  ? createJobRunner({
      clock: systemClock,
      logger,
      intervalMs: env.SCHEDULED_POSTS_INTERVAL_MS,
      name: 'scheduled-announcements',
      jobs: createScheduledAnnouncementJobs({ platform, db, logger }),
    })
  : null;
announcements?.start();

function shutdown(signal: string): void {
  logger.info({ signal }, 'Shutting down');
  server.close(() => {
    void Promise.all([dispatcher.stop(), lifecycle?.stop(), announcements?.stop()])
      .then(() => Promise.all([db.close(), platform.close()]))
      .then(() => process.exit(0));
  });
  // A clean-up pass cut off here rolls back the workspace it was on; the next start finishes it.
  // A dispatcher pass can outlast this (up to 20 sends of MAIL_SEND_TIMEOUT_MS each). Cut off
  // mid-send, its transaction rolls back and those rows stay pending, so a message already handed
  // to the mailer may go out again: delivery is at least once.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  shutdown('SIGINT');
});
