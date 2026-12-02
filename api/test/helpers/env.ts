import { loadEnv, type Env } from '../../src/config/env';

export const testEnv: Env = loadEnv({
  NODE_ENV: 'test',
  DATABASE_URL:
    process.env.TEST_DATABASE_URL ?? 'postgres://staffhub:staffhub@localhost:5432/staffhub_test',
  JWT_ACCESS_SECRET: 'test-secret-'.padEnd(48, 'x'),
  APP_WEB_URL: 'http://localhost:5173',
  MAIL_FROM: 'StaffHub <no-reply@staffhub.test>',
  PUBLIC_API_URL: 'http://localhost:4000',
  UPLOADS_DIR: './uploads-test',
  FILES_SIGNING_SECRET: 'test-files-secret-'.padEnd(48, 'y'),
  LOG_LEVEL: 'silent',
  LOGIN_RATE_LIMIT_PER_MINUTE: '1000',
  LOGIN_IP_RATE_LIMIT_PER_MINUTE: '1000',
});
