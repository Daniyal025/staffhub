import { Writable } from 'node:stream';
import { pino } from 'pino';
import request from 'supertest';
import { createLogger, redactUrl } from '../src/lib/logger';
import { buildTestApp } from './helpers/app';
import { testEnv } from './helpers/env';

describe('request logging', () => {
  it('keeps the token in a password-tokens path out of the log line', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk: Buffer, _enc, cb) {
        lines.push(chunk.toString());
        cb();
      },
    });
    const logger = pino({ level: 'info' }, stream);
    const { app } = buildTestApp({ logger });
    const token = 'SECRETtokenSECRETtokenSECRETtokenSECRETtok';
    await request(app).get(`/api/v1/auth/password-tokens/${token}`).expect(400);
    const log = lines.join('');
    expect(log).toContain('/api/v1/auth/password-tokens/[REDACTED]');
    expect(log).not.toContain(token);
  });

  it('request logs never contain the edge secret, the Authorization header or cookies', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk: Buffer, _enc, cb) {
        lines.push(chunk.toString());
        cb();
      },
    });
    const logger = createLogger({ LOG_LEVEL: 'info', NODE_ENV: 'test' }, stream);
    const secret = 'edge-secret-'.padEnd(40, 'x');
    const { app } = buildTestApp({ logger, env: { ...testEnv, EDGE_PROXY_SECRET: secret } });
    for (const edge of [secret, `${secret}-wrong`]) {
      await request(app).get('/api/v1/me').set({
        'X-Edge-Secret': edge,
        Authorization: 'Bearer hush-token',
        Cookie: 'a=hush-cookie',
      });
    }
    const log = lines.join('');
    expect(log.match(/request completed/g)).toHaveLength(2);
    expect(log).not.toContain('edge-secret-');
    expect(log).not.toContain('hush-');
  });

  it('request logs never contain the page a call came from: emailed links carry a token there', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk: Buffer, _enc, cb) {
        lines.push(chunk.toString());
        cb();
      },
    });
    const logger = createLogger({ LOG_LEVEL: 'info', NODE_ENV: 'test' }, stream);
    const { app } = buildTestApp({ logger });
    await request(app)
      .get('/api/v1/me')
      .set('Referer', 'https://app.example.com/reset-password?token=hush-token');
    const log = lines.join('');
    expect(log).toContain('request completed');
    expect(log).not.toContain('hush-token');
  });

  it('redactUrl masks only the segment after /password-tokens/', () => {
    expect(redactUrl('/api/v1/auth/password-tokens/abc?x=1')).toBe(
      '/api/v1/auth/password-tokens/[REDACTED]?x=1',
    );
    expect(redactUrl('/API/V1/AUTH/Password-Tokens/abc')).toBe(
      '/API/V1/AUTH/Password-Tokens/[REDACTED]',
    );
    expect(redactUrl('/api/v1/auth/login')).toBe('/api/v1/auth/login');
  });
});
