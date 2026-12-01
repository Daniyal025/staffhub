import 'dotenv/config';
import { createApp } from './app';
import { loadEnv } from './config/env';
import { systemClock } from './lib/clock';
import { createLogger } from './lib/logger';

const env = loadEnv(process.env);
const logger = createLogger(env);

// Replaced by the real connection pool in the database task.
const db = { ping: () => Promise.resolve(), close: () => Promise.resolve() };

const app = createApp({ env, db, clock: systemClock, logger });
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
