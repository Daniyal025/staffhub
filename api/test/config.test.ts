import { loadEnv } from '../src/config/env';
import { productionEnv } from './helpers/env';

const valid = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  PLATFORM_DATABASE_URL: 'postgres://p:p@localhost:5432/db',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
  FILES_SIGNING_SECRET: 'y'.repeat(32),
};

const prod = productionEnv();

describe('loadEnv', () => {
  it('parses a valid environment with defaults', () => {
    const env = loadEnv(valid);
    expect(env.PORT).toBe(4000);
    expect(env.ACCESS_TOKEN_TTL_SECONDS).toBe(900);
    expect(env.REFRESH_TOKEN_TTL_DAYS).toBe(7);
    expect(env.CORS_ORIGINS).toEqual([]);
    expect(env.INVITES_PER_WORKSPACE_PER_DAY).toBe(100);
    expect(env.SIGNUP_VERIFY_MAILS_MAX).toBe(5);
    expect(env.APP_WEB_URL).toBe('http://localhost:5173');
    expect(env.MAIL_FROM).toBe('StaffHub <no-reply@staffhub.test>');
    expect(env.UPLOADS_DIR).toBe('./uploads');
    expect(env.PUBLIC_API_URL).toBe('http://localhost:4000');
    expect(env.MAIL_DISPATCH_INTERVAL_MS).toBe(5000);
    expect(env.MAIL_SEND_TIMEOUT_MS).toBe(10_000);
    expect(env.MAIL_DAILY_CAP_PER_WORKSPACE).toBe(200);
    expect(env.MAIL_DAILY_CAP_GLOBAL).toBe(300);
    expect(env.MAIL_LOG_FULL_TEXT).toBe(false);
  });

  it('runs the clean-up jobs hourly by default and refuses an interval under a minute', () => {
    const env = loadEnv(valid);
    expect(env.LIFECYCLE_JOBS_ENABLED).toBe(true);
    expect(env.LIFECYCLE_JOB_INTERVAL_MS).toBe(3_600_000);
    expect(loadEnv({ ...valid, LIFECYCLE_JOBS_ENABLED: 'false' }).LIFECYCLE_JOBS_ENABLED).toBe(
      false,
    );
    expect(() => loadEnv({ ...valid, LIFECYCLE_JOB_INTERVAL_MS: '59999' })).toThrow(
      /LIFECYCLE_JOB_INTERVAL_MS/,
    );
  });

  it('SCHEDULED_POSTS_INTERVAL_MS defaults to 60000 and refuses 9999', () => {
    expect(loadEnv(valid).SCHEDULED_POSTS_INTERVAL_MS).toBe(60_000);
    expect(
      loadEnv({ ...valid, SCHEDULED_POSTS_INTERVAL_MS: '10000' }).SCHEDULED_POSTS_INTERVAL_MS,
    ).toBe(10_000);
    expect(() => loadEnv({ ...valid, SCHEDULED_POSTS_INTERVAL_MS: '9999' })).toThrow(
      /SCHEDULED_POSTS_INTERVAL_MS/,
    );
  });

  it('operator sign-in is off without OPERATOR_JWT_SECRET, which must be long and its own', () => {
    const env = loadEnv(valid);
    expect(env.OPERATOR_JWT_SECRET).toBeUndefined();
    expect(env.OPERATOR_TOKEN_TTL_SECONDS).toBe(1800);
    expect(loadEnv({ ...valid, OPERATOR_JWT_SECRET: '' }).OPERATOR_JWT_SECRET).toBeUndefined();
    expect(loadEnv({ ...valid, OPERATOR_JWT_SECRET: 'o'.repeat(32) }).OPERATOR_JWT_SECRET).toBe(
      'o'.repeat(32),
    );
    expect(() => loadEnv({ ...valid, OPERATOR_JWT_SECRET: 'o'.repeat(31) })).toThrow(
      /OPERATOR_JWT_SECRET/,
    );
    expect(() => loadEnv({ ...valid, OPERATOR_JWT_SECRET: valid.JWT_ACCESS_SECRET })).toThrow(
      /OPERATOR_JWT_SECRET: must differ from JWT_ACCESS_SECRET/,
    );
  });

  it('refuses MAIL_LOG_FULL_TEXT in production, which would log live links', () => {
    expect(loadEnv({ ...valid, MAIL_LOG_FULL_TEXT: 'true' }).MAIL_LOG_FULL_TEXT).toBe(true);
    expect(() => loadEnv({ ...prod, MAIL_LOG_FULL_TEXT: 'true' })).toThrow(
      /MAIL_LOG_FULL_TEXT: must not be true in production/,
    );
    expect(loadEnv({ ...prod, MAIL_LOG_FULL_TEXT: 'false' }).MAIL_LOG_FULL_TEXT).toBe(false);
  });

  it('requires PLATFORM_DATABASE_URL', () => {
    expect(() => loadEnv({ ...valid, PLATFORM_DATABASE_URL: undefined })).toThrow(
      /PLATFORM_DATABASE_URL/,
    );
  });

  it('requires PUBLIC_API_URL in production only', () => {
    expect(() => loadEnv({ ...prod, PUBLIC_API_URL: undefined })).toThrow(/PUBLIC_API_URL/);
    expect(loadEnv({ ...prod }).PUBLIC_API_URL).toBe('https://app.example.com');
  });

  it('requires a long FILES_SIGNING_SECRET', () => {
    expect(() => loadEnv({ ...valid, FILES_SIGNING_SECRET: undefined })).toThrow(
      /FILES_SIGNING_SECRET/,
    );
    expect(() => loadEnv({ ...valid, FILES_SIGNING_SECRET: 'short' })).toThrow(
      /FILES_SIGNING_SECRET/,
    );
  });

  it('splits CORS_ORIGINS on commas and trims', () => {
    expect(
      loadEnv({ ...valid, CORS_ORIGINS: 'http://a.test, http://b.test' }).CORS_ORIGINS,
    ).toEqual(['http://a.test', 'http://b.test']);
  });

  it('defaults COOKIE_SECURE to true only in production', () => {
    expect(loadEnv(valid).COOKIE_SECURE).toBe(false);
    expect(loadEnv({ ...prod }).COOKIE_SECURE).toBe(true);
    expect(loadEnv({ ...valid, COOKIE_SECURE: 'true' }).COOKIE_SECURE).toBe(true);
  });

  it('BACKGROUND_IDLE_INTERVAL_MS defaults to an hour, between a minute and a day', () => {
    expect(loadEnv(valid).BACKGROUND_IDLE_INTERVAL_MS).toBe(3_600_000);
    for (const ms of ['59999', '86400001']) {
      expect(() => loadEnv({ ...valid, BACKGROUND_IDLE_INTERVAL_MS: ms })).toThrow(
        /BACKGROUND_IDLE_INTERVAL_MS/,
      );
    }
  });

  it('MAIL_DAILY_RESERVE must be below MAIL_DAILY_CAP_GLOBAL', () => {
    expect(loadEnv(valid).MAIL_DAILY_RESERVE).toBe(0);
    const caps = { ...valid, MAIL_DAILY_CAP_GLOBAL: '95' };
    expect(loadEnv({ ...caps, MAIL_DAILY_RESERVE: '94' }).MAIL_DAILY_RESERVE).toBe(94);
    expect(() => loadEnv({ ...caps, MAIL_DAILY_RESERVE: '95' })).toThrow(
      /MAIL_DAILY_RESERVE: must be below MAIL_DAILY_CAP_GLOBAL/,
    );
  });

  it('MAIL_DAILY_RESERVE_PER_WORKSPACE must be below MAIL_DAILY_CAP_PER_WORKSPACE', () => {
    expect(loadEnv(valid).MAIL_DAILY_RESERVE_PER_WORKSPACE).toBe(0);
    const caps = { ...valid, MAIL_DAILY_CAP_PER_WORKSPACE: '40' };
    const reserve = (value: string) => ({ ...caps, MAIL_DAILY_RESERVE_PER_WORKSPACE: value });
    expect(loadEnv(reserve('39')).MAIL_DAILY_RESERVE_PER_WORKSPACE).toBe(39);
    expect(() => loadEnv(reserve('40'))).toThrow(
      /MAIL_DAILY_RESERVE_PER_WORKSPACE: must be below MAIL_DAILY_CAP_PER_WORKSPACE/,
    );
  });

  it('MAIL_SMTP_URL is optional and must be an SMTP address', () => {
    expect(loadEnv({ ...valid, MAIL_SMTP_URL: '' }).MAIL_SMTP_URL).toBeUndefined();
    expect(loadEnv({ ...valid, MAIL_SMTP_URL: 'smtps://u:p@smtp.example.com' }).MAIL_SMTP_URL).toBe(
      'smtps://u:p@smtp.example.com',
    );
    expect(() => loadEnv({ ...valid, MAIL_SMTP_URL: 'https://smtp.example.com' })).toThrow(
      /MAIL_SMTP_URL/,
    );
    expect(() => loadEnv({ ...valid, MAIL_IDEMPOTENCY_HEADER: 'Bad: header' })).toThrow(
      /MAIL_IDEMPOTENCY_HEADER/,
    );
  });

  it('STORAGE_DRIVER=s3 names every missing S3 variable in one error', () => {
    expect(loadEnv(valid).STORAGE_DRIVER).toBe('local');
    expect(() => loadEnv({ ...valid, STORAGE_DRIVER: 's3', S3_BUCKET: '' })).toThrow(
      /S3_ENDPOINT[\s\S]*S3_BUCKET[\s\S]*S3_ACCESS_KEY_ID[\s\S]*S3_SECRET_ACCESS_KEY/,
    );
    const env = loadEnv({
      ...valid,
      STORAGE_DRIVER: 's3',
      S3_ENDPOINT: 'https://store.example.com',
      S3_BUCKET: 'files',
      S3_ACCESS_KEY_ID: 'id',
      S3_SECRET_ACCESS_KEY: 'key',
    });
    expect(env.S3_REGION).toBe('auto');
  });

  describe('in production', () => {
    const remoteDb = 'postgres://u:p@db.example.com/app';

    it.each([
      ['EDGE_PROXY_SECRET', { EDGE_PROXY_SECRET: undefined }],
      ['EDGE_PROXY_SECRET', { EDGE_PROXY_SECRET: 'e'.repeat(31) }],
      ['TURNSTILE_SECRET_KEY', { TURNSTILE_SECRET_KEY: '' }],
      ['MAIL_SMTP_URL', { MAIL_SMTP_URL: undefined }],
      ['MAIL_FROM', { MAIL_FROM: undefined }],
      ['STORAGE_DRIVER', { STORAGE_DRIVER: 'local' }],
      ['STORAGE_DRIVER', { STORAGE_DRIVER: undefined }],
      ['PRODUCT_NAME', { PRODUCT_NAME: undefined }],
      ['DATABASE_URL', { DATABASE_URL: remoteDb }],
      ['DATABASE_URL', { DATABASE_URL: `${remoteDb}?sslmode=require` }],
      ['PLATFORM_DATABASE_URL', { PLATFORM_DATABASE_URL: `${remoteDb}?sslmode=no-verify` }],
      [
        'APP_WEB_URL',
        { APP_WEB_URL: 'http://app.example.com', PUBLIC_API_URL: 'http://app.example.com' },
      ],
      ['PUBLIC_API_URL', { PUBLIC_API_URL: 'https://api.example.com' }],
      ['PUBLIC_API_URL', { PUBLIC_API_URL: undefined }],
      ['COOKIE_SECURE', { COOKIE_SECURE: 'false' }],
      ['MAIL_LOG_FULL_TEXT', { MAIL_LOG_FULL_TEXT: 'true' }],
    ])('%s is refused when it is %p', (name, change) => {
      let problems: string[] = [];
      try {
        loadEnv(productionEnv(change));
      } catch (error) {
        problems = (error as Error).message.split('\n').slice(1);
      }
      expect(problems.map((problem) => problem.split(':')[0])).toEqual([name]);
    });

    it('the complete environment passes, and so does one whose services are on this machine', () => {
      expect(loadEnv(productionEnv())).toMatchObject({
        COOKIE_SECURE: true,
        PRODUCT_NAME: 'Rosterly',
        EDGE_PROXY_SECRET: 'e'.repeat(32),
      });
      expect(() =>
        loadEnv(
          productionEnv({
            DATABASE_URL: 'postgres://u:p@postgres:5432/app?sslmode=disable',
            PLATFORM_DATABASE_URL: 'postgres://u:p@localhost:5432/app',
            APP_WEB_URL: 'http://localhost:8787',
            PUBLIC_API_URL: 'http://localhost:8787',
          }),
        ),
      ).not.toThrow();
    });

    it('none of it is asked for in development', () => {
      const env = loadEnv({ ...valid, DATABASE_URL: remoteDb, EDGE_PROXY_SECRET: '' });
      expect(env.EDGE_PROXY_SECRET).toBeUndefined();
      expect(env.PRODUCT_NAME).toBe('StaffHub');
    });
  });

  it('names every invalid key in one error', () => {
    expect(() => loadEnv({ JWT_ACCESS_SECRET: 'short' })).toThrow(
      /DATABASE_URL[\s\S]*JWT_ACCESS_SECRET/,
    );
  });
});
