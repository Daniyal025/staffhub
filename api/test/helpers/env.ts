import { loadEnv, type Env } from '../../src/config/env';

/** The owner/migration role: truncation and raw assertions only. */
export const testMigrationUrl =
  process.env.TEST_MIGRATION_DATABASE_URL ??
  'postgres://staffhub:staffhub@localhost:5432/staffhub_test';

export const testPlatformUrl =
  process.env.TEST_PLATFORM_DATABASE_URL ??
  'postgres://staffhub_platform:ci-platform-password@localhost:5432/staffhub_test';

export const testEnv: Env = loadEnv({
  NODE_ENV: 'test',
  DATABASE_URL:
    process.env.TEST_DATABASE_URL ??
    'postgres://staffhub_app:ci-app-password@localhost:5432/staffhub_test',
  PLATFORM_DATABASE_URL: testPlatformUrl,
  JWT_ACCESS_SECRET: 'test-secret-'.padEnd(48, 'x'),
  OPERATOR_JWT_SECRET: 'test-operator-secret-'.padEnd(48, 'z'),
  APP_WEB_URL: 'http://localhost:5173',
  MAIL_FROM: 'StaffHub <no-reply@staffhub.test>',
  PUBLIC_API_URL: 'http://localhost:4000',
  UPLOADS_DIR: './uploads-test',
  FILES_SIGNING_SECRET: 'test-files-secret-'.padEnd(48, 'y'),
  LOG_LEVEL: 'silent',
  LIFECYCLE_JOBS_ENABLED: 'false',
  LOGIN_RATE_LIMIT_PER_MINUTE: '1000',
  LOGIN_IP_RATE_LIMIT_PER_MINUTE: '1000',
});

/** One complete, valid production environment, with changes laid over it. */
export function productionEnv(changes: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'production',
    PRODUCT_NAME: 'Rosterly',
    DATABASE_URL: 'postgres://staffhub_app:p@db.example.com/app?sslmode=verify-full',
    PLATFORM_DATABASE_URL: 'postgres://staffhub_platform:p@db.example.com/app?sslmode=verify-full',
    JWT_ACCESS_SECRET: 'j'.repeat(32),
    FILES_SIGNING_SECRET: 'f'.repeat(32),
    EDGE_PROXY_SECRET: 'e'.repeat(32),
    TURNSTILE_SECRET_KEY: 'turnstile-secret',
    APP_WEB_URL: 'https://app.example.com',
    PUBLIC_API_URL: 'https://app.example.com',
    MAIL_FROM: 'Rosterly <no-reply@example.com>',
    MAIL_SMTP_URL: 'smtps://user:key@smtp.example.com',
    STORAGE_DRIVER: 's3',
    S3_ENDPOINT: 'https://store.example.com',
    S3_BUCKET: 'files',
    S3_ACCESS_KEY_ID: 'id',
    S3_SECRET_ACCESS_KEY: 'key',
    ...changes,
  };
}
