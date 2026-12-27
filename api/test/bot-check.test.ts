import express from 'express';
import request from 'supertest';
import { createAllowAllBotCheck, createTurnstileBotCheck } from '../src/lib/bot-check';
import { createLogger } from '../src/lib/logger';
import { errorHandler } from '../src/middleware/error-handler';
import { requireBotCheck } from '../src/middleware/require-bot-check';
import { loadEnv } from '../src/config/env';
import { productionEnv, testEnv } from './helpers/env';
import { fakeBotCheck } from './helpers/bot-check';

const logger = createLogger({ LOG_LEVEL: 'silent', NODE_ENV: 'test' });
const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function check(fetchImpl: typeof fetch, timeoutMs?: number) {
  return createTurnstileBotCheck({ secret: 's3cret', fetchImpl, logger, timeoutMs });
}

describe('createTurnstileBotCheck', () => {
  it('success true passes', async () => {
    const fetchImpl = jest.fn(() => Promise.resolve(json({ success: true })));
    await expect(check(fetchImpl as unknown as typeof fetch).verify('t', '1.2.3.4')).resolves.toBe(
      true,
    );
  });

  it('success false fails', async () => {
    const fetchImpl = jest.fn(() => Promise.resolve(json({ success: false })));
    await expect(check(fetchImpl as unknown as typeof fetch).verify('t', undefined)).resolves.toBe(
      false,
    );
  });

  it('a network error fails closed', async () => {
    const fetchImpl = jest.fn(() => Promise.reject(new Error('down')));
    await expect(check(fetchImpl as unknown as typeof fetch).verify('t', '1.2.3.4')).resolves.toBe(
      false,
    );
  });

  it('a timeout fails closed and aborts the request', async () => {
    let aborted = false;
    const fetchImpl = jest.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            aborted = true;
            reject(new Error('aborted'));
          });
        }),
    );
    await expect(
      check(fetchImpl as unknown as typeof fetch, 20).verify('t', '1.2.3.4'),
    ).resolves.toBe(false);
    expect(aborted).toBe(true);
  });

  it('a non-2xx answer or a non-JSON body fails closed', async () => {
    const bad = jest.fn(() => Promise.resolve(json({ success: true }, 500)));
    await expect(check(bad as unknown as typeof fetch).verify('t', undefined)).resolves.toBe(false);
    const html = jest.fn(() => Promise.resolve(new Response('<html>', { status: 200 })));
    await expect(check(html as unknown as typeof fetch).verify('t', undefined)).resolves.toBe(
      false,
    );
  });

  it('it sends the secret, the token and the remote IP', async () => {
    const fetchImpl = jest.fn((_url: string, _init: RequestInit) =>
      Promise.resolve(json({ success: true })),
    );
    await check(fetchImpl as unknown as typeof fetch).verify('tok-1', '9.8.7.6');
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(init.method).toBe('POST');
    const body = new URLSearchParams(init.body as URLSearchParams);
    expect(body.get('secret')).toBe('s3cret');
    expect(body.get('response')).toBe('tok-1');
    expect(body.get('remoteip')).toBe('9.8.7.6');
  });

  it('omits remoteip when the address is unknown', async () => {
    const fetchImpl = jest.fn((_url: string, _init: RequestInit) =>
      Promise.resolve(json({ success: true })),
    );
    await check(fetchImpl as unknown as typeof fetch).verify('tok-1', undefined);
    const [, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(new URLSearchParams(init.body as URLSearchParams).has('remoteip')).toBe(false);
  });
});

describe('createAllowAllBotCheck', () => {
  it('passes everything and warns once', async () => {
    const warn = jest.fn();
    const allow = createAllowAllBotCheck({ warn } as unknown as typeof logger);
    await expect(allow.verify('x', undefined)).resolves.toBe(true);
    await expect(allow.verify('y', undefined)).resolves.toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('requireBotCheck', () => {
  const app = express();
  app.use(express.json());
  app.post('/guarded', requireBotCheck(fakeBotCheck), (_req, res) => {
    res.json({ ok: true });
  });
  app.use(errorHandler);

  it.each([
    ['a missing body', undefined],
    ['a missing token', {}],
    ['a non-string token', { turnstileToken: 5 }],
    ['an empty token', { turnstileToken: '' }],
    ['an over-long token', { turnstileToken: 'x'.repeat(2049) }],
    ['a failed token', { turnstileToken: 'nope' }],
  ])('answers 403 BOT_CHECK_FAILED for %s', async (_name, body) => {
    const req = request(app).post('/guarded');
    const res = await (body === undefined ? req : req.send(body)).expect(403);
    expect((res.body as { code: string }).code).toBe('BOT_CHECK_FAILED');
  });

  it('lets a passing token through', async () => {
    await request(app).post('/guarded').send({ turnstileToken: 'pass' }).expect(200);
  });
});

describe('TURNSTILE_SECRET_KEY', () => {
  const base = {
    DATABASE_URL: testEnv.DATABASE_URL,
    PLATFORM_DATABASE_URL: testEnv.PLATFORM_DATABASE_URL,
    JWT_ACCESS_SECRET: testEnv.JWT_ACCESS_SECRET,
    FILES_SIGNING_SECRET: testEnv.FILES_SIGNING_SECRET,
    PUBLIC_API_URL: 'https://api.example.com',
  };

  it('is optional outside production', () => {
    expect(loadEnv({ ...base, NODE_ENV: 'development' }).TURNSTILE_SECRET_KEY).toBeUndefined();
  });

  it('treats an empty value as unset', () => {
    expect(loadEnv({ ...base, TURNSTILE_SECRET_KEY: '' }).TURNSTILE_SECRET_KEY).toBeUndefined();
  });

  it('is required in production', () => {
    expect(() => loadEnv(productionEnv({ TURNSTILE_SECRET_KEY: undefined }))).toThrow(
      /TURNSTILE_SECRET_KEY/,
    );
    expect(loadEnv(productionEnv({ TURNSTILE_SECRET_KEY: 'k' })).TURNSTILE_SECRET_KEY).toBe('k');
  });
});
