import { loadEnv, type Env } from '../../src/config/env';

export const testEnv: Env = loadEnv({
  NODE_ENV: 'test',
  DATABASE_URL:
    process.env.TEST_DATABASE_URL ?? 'postgres://staffhub:staffhub@localhost:5432/staffhub_test',
  JWT_ACCESS_SECRET: 'test-secret-'.padEnd(48, 'x'),
  LOG_LEVEL: 'silent',
  LOGIN_RATE_LIMIT_PER_MINUTE: '1000',
  LOGIN_IP_RATE_LIMIT_PER_MINUTE: '1000',
});
