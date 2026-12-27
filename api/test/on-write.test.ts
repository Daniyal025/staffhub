import { Router } from 'express';
import request from 'supertest';
import { buildTestApp } from './helpers/app';

const onWrite = jest.fn();
const extraRouter = Router();
extraRouter.all('/echo/:status', (req, res) => {
  res.status(Number(req.params.status)).json({});
});
const { app } = buildTestApp({ onWrite, extraRouter });

describe('onWrite', () => {
  it.each(['post', 'put', 'patch', 'delete'] as const)('%s calls it once', async (method) => {
    await request(app)[method]('/api/v1/echo/200').expect(200);
    expect(onWrite).toHaveBeenCalledTimes(1);
  });

  it('a refused write calls it too', async () => {
    await request(app).post('/api/v1/echo/404').expect(404);
    expect(onWrite).toHaveBeenCalledTimes(1);
  });

  it('GET requests and 5xx answers do not call onWrite', async () => {
    await request(app).get('/api/v1/echo/200').expect(200);
    await request(app).get('/health').expect(200);
    await request(app).options('/api/v1/echo/200');
    await request(app).post('/api/v1/echo/500').expect(500);
    await request(app).post('/api/v1/echo/503').expect(503);
    expect(onWrite).not.toHaveBeenCalled();
  });
});
