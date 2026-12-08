import request from 'supertest';
import { buildTestApp } from './helpers/app';
import { createOrg, truncateAll } from './helpers/db';

const { app } = buildTestApp();
const URL = '/api/v1/signup/workspace-availability';

beforeEach(async () => {
  await truncateAll();
});

const ask = (workspace: string) => request(app).get(URL).query({ workspace });

describe('GET /signup/workspace-availability', () => {
  it('a free name is available', async () => {
    const res = await ask('acme').expect(200);
    expect(res.body).toEqual({ workspace: 'acme', available: true, reason: null });
  });

  it('normalises the name it judges', async () => {
    const res = await ask('  Acme ').expect(200);
    expect(res.body).toEqual({ workspace: 'acme', available: true, reason: null });
  });

  it('test-org is taken, and so is TEST-ORG', async () => {
    for (const name of ['test-org', 'TEST-ORG']) {
      const res = await ask(name).expect(200);
      expect(res.body).toEqual({ workspace: 'test-org', available: false, reason: 'taken' });
    }
  });

  it.each(['pending_verification', 'suspended', 'pending_deletion'] as const)(
    "a %s workspace's name is taken",
    async (status) => {
      await createOrg({ slug: 'newco', status });
      const res = await ask('newco').expect(200);
      expect(res.body).toEqual({ workspace: 'newco', available: false, reason: 'taken' });
    },
  );

  it('admin and demo-abc are reserved', async () => {
    for (const name of ['admin', 'demo-abc', 'ADMIN']) {
      const res = await ask(name).expect(200);
      expect((res.body as { reason: string }).reason).toBe('reserved');
      expect((res.body as { available: boolean }).available).toBe(false);
    }
  });

  it.each(['a b', 'ab', 'x'.repeat(33), 'café', '-abc', 'a--b'])(
    '%j is invalid with 200, never 400 or 500',
    async (name) => {
      const res = await ask(name).expect(200);
      expect(res.body).toEqual({ workspace: name.trim(), available: false, reason: 'invalid' });
    },
  );

  it('a missing or repeated workspace parameter is invalid with 200', async () => {
    const missing = await request(app).get(URL).expect(200);
    expect(missing.body).toEqual({ workspace: '', available: false, reason: 'invalid' });
    const twice = await request(app).get(`${URL}?workspace=a&workspace=b`).expect(200);
    expect((twice.body as { reason: string }).reason).toBe('invalid');
    const obj = await request(app).get(`${URL}?workspace[x]=1`).expect(200);
    expect((obj.body as { reason: string }).reason).toBe('invalid');
  });

  it('judges invalid before reserved', async () => {
    const res = await ask('ad').expect(200);
    expect((res.body as { reason: string }).reason).toBe('invalid');
  });
});
