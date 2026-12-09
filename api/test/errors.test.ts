import { Router } from 'express';
import request from 'supertest';
import { z } from 'zod';
import { validate } from '../src/middleware/validate';
import { buildTestApp } from './helpers/app';

const extraRouter = Router();
extraRouter.post(
  '/echo',
  validate({ body: z.object({ n: z.number().optional() }) }),
  (req, res) => {
    res.json(req.body);
  },
);
extraRouter.get(
  '/query-probe',
  validate({ query: z.object({ q: z.string().min(2) }) }),
  (req, res) => {
    res.json(req.validatedQuery);
  },
);
extraRouter.get('/items/:id', (req, res) => {
  res.json({ id: req.params.id });
});
extraRouter.get('/half', (_req, res) => {
  res.write('x');
  throw new Error('late');
});
extraRouter.get('/explode', () => {
  throw new Error('secret internal detail');
});

const { app } = buildTestApp({ extraRouter });

describe('problem+json errors', () => {
  it('returns 404 NOT_FOUND for unknown routes', async () => {
    const res = await request(app).get('/api/v1/nope').expect(404);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body).toMatchObject({
      type: 'about:blank',
      status: 404,
      code: 'NOT_FOUND',
      requestId: expect.any(String),
    });
  });

  it('returns 400 MALFORMED_JSON for broken JSON', async () => {
    const res = await request(app)
      .post('/api/v1/echo')
      .set('content-type', 'application/json')
      .send('{"a":')
      .expect(400);
    expect(res.body.code).toBe('MALFORMED_JSON');
  });

  it('returns 413 PAYLOAD_TOO_LARGE above 100kb', async () => {
    const res = await request(app)
      .post('/api/v1/echo')
      .send({ a: 'x'.repeat(110_000) })
      .expect(413);
    expect(res.body.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('lists field errors on body validation failure', async () => {
    const res = await request(app).post('/api/v1/echo').send({ n: 'not-a-number' }).expect(400);
    expect(res.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      errors: [{ path: 'n', message: expect.any(String) }],
    });
  });

  it('exposes parsed query values as validatedQuery', async () => {
    await request(app).get('/api/v1/query-probe?q=abc').expect(200, { q: 'abc' });
    const res = await request(app).get('/api/v1/query-probe?q=a').expect(400);
    expect(res.body.errors[0].path).toBe('q');
  });

  it('answers 400 VALIDATION_FAILED for a malformed percent-escape in a path parameter', async () => {
    const res = await request(app).get('/api/v1/items/%E0%A4%A').expect(400);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body).toMatchObject({
      status: 400,
      code: 'VALIDATION_FAILED',
      errors: [{ path: 'params', message: expect.any(String) }],
    });
  });

  it('maps other body-parser client errors to their 4xx status', async () => {
    const res = await request(app)
      .post('/api/v1/echo')
      .set('content-type', 'application/json')
      .set('content-encoding', 'foo')
      .send('{}')
      .expect(415);
    expect(res.body.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('does not crash when an error happens after headers were sent', async () => {
    const res = await request(app).get('/api/v1/half');
    expect(res.status).toBe(200);
  });

  it('hides internals on unexpected errors', async () => {
    const res = await request(app).get('/api/v1/explode').expect(500);
    expect(res.body).toMatchObject({ status: 500, code: 'INTERNAL' });
    expect(JSON.stringify(res.body)).not.toMatch(/secret internal detail|stack/);
  });
});

describe('request ids', () => {
  it('echoes a valid incoming X-Request-Id', async () => {
    const id = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
    const res = await request(app).get('/api/v1/nope').set('X-Request-Id', id);
    expect(res.headers['x-request-id']).toBe(id);
    expect(res.body.requestId).toBe(id);
  });

  it('replaces a non-uuid X-Request-Id with a fresh one', async () => {
    const res = await request(app).get('/api/v1/nope').set('X-Request-Id', '<script>');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
});
