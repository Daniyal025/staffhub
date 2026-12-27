import { Router } from 'express';
import request from 'supertest';
import { EDGE_CLIENT_IP_HEADER, EDGE_SECRET_HEADER } from '../src/middleware/edge-guard';
import { buildTestApp } from './helpers/app';
import { truncateAll } from './helpers/db';
import { testEnv } from './helpers/env';

const SECRET = 'an-edge-secret-of-enough-length-0123';
const extraRouter = Router();
extraRouter.get('/seen', (req, res) => {
  res.json({ ip: req.ip, headers: Object.keys(req.headers) });
});
const guarded = (overrides = {}) =>
  buildTestApp({
    env: { ...testEnv, TRUST_PROXY_HOPS: 1, EDGE_PROXY_SECRET: SECRET, ...overrides },
    extraRouter,
  }).app;
const app = guarded();
const via = (ip: string) => ({ [EDGE_SECRET_HEADER]: SECRET, [EDGE_CLIENT_IP_HEADER]: ip });

/** A wrong sign-in from ip, claiming forwardedFor. */
async function signIn(target: typeof app, ip: string, forwardedFor: string): Promise<number> {
  const res = await request(target)
    .post('/api/v1/auth/login')
    .set({ ...via(ip), 'X-Forwarded-For': forwardedFor })
    .send({ workspace: 'test-org', email: `${forwardedFor}@x.test`, password: 'wrong-password' });
  return res.status;
}

beforeAll(async () => {
  await truncateAll();
});

describe('edge guard', () => {
  it.each(['/api/v1/seen', '/files/a/b.png', '/docs/', '/openapi.json'])(
    '403 FORBIDDEN without the secret or with a wrong one, for %s',
    async (path) => {
      for (const headers of [{}, { [EDGE_SECRET_HEADER]: 'wrong' }, { [EDGE_SECRET_HEADER]: '' }]) {
        const res = await request(app).get(path).set(headers);
        expect(res.status).toBe(403);
        expect(res.body).toMatchObject({ code: 'FORBIDDEN' });
      }
    },
  );

  it('a refused caller is turned away before its body is read', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{not json');
    expect(res.status).toBe(403);
  });

  it('/health answers without the secret', async () => {
    await request(app).get('/health').expect(200);
  });

  it('with no EDGE_PROXY_SECRET nothing is guarded', async () => {
    await request(guarded({ EDGE_PROXY_SECRET: undefined }))
      .get('/openapi.json')
      .expect(200);
  });

  it('takes the client address from the proxy and passes neither header on', async () => {
    for (const ip of ['203.0.113.7', '2001:db8::7']) {
      const res = await request(app).get('/api/v1/seen').set(via(ip)).expect(200);
      expect(res.body).toMatchObject({ ip });
      const { headers } = res.body as { headers: string[] };
      expect(headers).not.toContain(EDGE_SECRET_HEADER);
      expect(headers).not.toContain(EDGE_CLIENT_IP_HEADER);
    }
  });

  it('a client address that is not an IP address is ignored in favour of the socket address', async () => {
    for (const bad of ['not-an-ip', '1.2.3.4, 5.6.7.8']) {
      const res = await request(app)
        .get('/api/v1/seen')
        .set({ ...via(bad), 'X-Forwarded-For': '9.9.9.9' })
        .expect(200);
      expect((res.body as { ip: string }).ip).toMatch(/127\.0\.0\.1$|^::1$/);
    }
  });

  it('sign-in limits count the address from the proxy, whatever X-Forwarded-For says', async () => {
    const limited = guarded({ LOGIN_IP_RATE_LIMIT_PER_MINUTE: 3 });
    const statuses: number[] = [];
    for (let i = 1; i <= 4; i++) {
      statuses.push(await signIn(limited, '203.0.113.9', `198.51.100.${String(i)}`));
    }
    expect(statuses).toEqual([401, 401, 401, 429]);
  });

  it('two addresses from the proxy have separate limits', async () => {
    const limited = guarded({ LOGIN_IP_RATE_LIMIT_PER_MINUTE: 1 });
    expect(await signIn(limited, '203.0.113.1', '10.0.0.1')).toBe(401);
    expect(await signIn(limited, '203.0.113.2', '10.0.0.1')).toBe(401);
    expect(await signIn(limited, '203.0.113.1', '10.0.0.1')).toBe(429);
  });
});
