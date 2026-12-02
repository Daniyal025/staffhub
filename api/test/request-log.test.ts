import { Writable } from 'node:stream';
import { pino } from 'pino';
import request from 'supertest';
import { redactUrl } from '../src/lib/logger';
import { buildTestApp } from './helpers/app';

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
