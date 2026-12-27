import 'dotenv/config';
import { createApp } from './app';
import { loadEnv } from './config/env';
import { createDb } from './db/db';
import { assertRestrictedRoles } from './db/role-check';
import { systemClock } from './lib/clock';
import { createAllowAllBotCheck, createTurnstileBotCheck } from './lib/bot-check';
import { createStorage } from './lib/create-storage';
import { createLogger } from './lib/logger';
import { createConsoleMailer } from './lib/mailer';
import { createSmtpMailer } from './lib/smtp-mailer';
import { createEmailDispatcher } from './platform/email-dispatcher';
import { createJobRunner } from './platform/lifecycle/job-runner';
import { createAnnouncementLoop } from './platform/scheduled-announcements';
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

const storage = createStorage(env);
const mailer = env.MAIL_SMTP_URL
  ? createSmtpMailer({
      url: env.MAIL_SMTP_URL,
      from: env.MAIL_FROM,
      timeoutMs: env.MAIL_SEND_TIMEOUT_MS,
      idempotencyHeader: env.MAIL_IDEMPOTENCY_HEADER,
    })
  : createConsoleMailer(logger, { logFullText: env.MAIL_LOG_FULL_TEXT });
const dispatcher = createEmailDispatcher({ platform, mailer, clock: systemClock, logger, env });
const announcements = env.LIFECYCLE_JOBS_ENABLED
  ? createAnnouncementLoop({ platform, db, clock: systemClock, logger, env })
  : null;

/** Something changed: there may be mail to send or an announcement to schedule. */
const wakeLoops = (): void => {
  dispatcher.wake();
  announcements?.wake();
};
const lifecycle = env.LIFECYCLE_JOBS_ENABLED
  ? createJobRunner({
      clock: systemClock,
      logger,
      intervalMs: env.LIFECYCLE_JOB_INTERVAL_MS,
      jobs: createLifecycleJobs({ platform, storage, logger, env }),
      onChanged: wakeLoops,
    })
  : null;

const app = createApp({
  env,
  db,
  clock: systemClock,
  logger,
  storage,
  onWrite: wakeLoops,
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
async function start(): Promise<void> {
  // Nothing is served until both logins are known to be held to row-level security.
  await assertRestrictedRoles(env);

  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT }, 'StaffHub API listening');
  });

  dispatcher.start();
  announcements?.start();
  lifecycle?.start();

  function shutdown(signal: string): void {
    logger.info({ signal }, 'Shutting down');
    server.close(() => {
      void Promise.all([dispatcher.stop(), lifecycle?.stop(), announcements?.stop()])
        .then(() => mailer.close?.())
        .then(() => Promise.all([db.close(), platform.close()]))
        .then(() => process.exit(0));
    });
    // A clean-up pass cut off here rolls back the workspace it was on; the next start finishes it.
    // A dispatcher pass can outlast this (up to 20 sends of MAIL_SEND_TIMEOUT_MS each). Cut off
    // mid-send, its transaction rolls back and those rows stay pending. A message already handed to
    // the mail server is then sent again with the same id, for the provider to drop.
    setTimeout(() => process.exit(1), 10_000).unref();
  }

  process.on('SIGTERM', () => {
    shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    shutdown('SIGINT');
  });
}

start().catch((err: unknown) => {
  logger.fatal({ err }, 'The API could not start');
  process.exit(1);
});
