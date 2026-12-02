import request from 'supertest';
import { buildTestApp } from './helpers/app';
import { getTestDb } from './helpers/db';

describe('GET /health', () => {
  it('reports ok when the database answers', async () => {
    const { app } = buildTestApp();
    await request(app).get('/health').expect(200, { status: 'ok', db: 'up' });
  });

  it('reports degraded when the database is down', async () => {
    const { app } = buildTestApp({
      db: { ...getTestDb(), ping: () => Promise.reject(new Error('down')) },
    });
    await request(app).get('/health').expect(503, { status: 'degraded', db: 'down' });
  });

  it('sets security headers', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
