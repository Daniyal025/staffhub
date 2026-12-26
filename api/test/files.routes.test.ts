import { Readable } from 'node:stream';
import request from 'supertest';
import { FixedClock } from '../src/lib/clock';
import { buildTestApp } from './helpers/app';
import { getOwnerTestDb, getTestDb, truncateAll } from './helpers/db';
import { createUser, DEFAULT_PASSWORD } from './helpers/factories';
import { TEST_PUBLIC_URL } from './helpers/storage';

const db = getTestDb();
const owner = getOwnerTestDb();
const clock = new FixedClock('2026-12-02T09:00:00.000Z');
const { app, deps } = buildTestApp({ clock });
const storage = deps.storage;
const png = Buffer.from('89504e470d0a1a0a00', 'hex');

const pathOf = (url: string): string => url.slice(TEST_PUBLIC_URL.length);
const signed = (key: string): string =>
  pathOf(storage.signedUrl(key, { ttlSeconds: 3600, now: clock.now() }));

beforeEach(async () => {
  await truncateAll();
});

describe('GET /files/*key', () => {
  it('serves a PDF as a download with its signed name', async () => {
    await storage.put('orgs/o1/documents/d1/v.pdf', Buffer.from('%PDF-1.4'), 'application/pdf');
    const url = storage.signedUrl('orgs/o1/documents/d1/v.pdf', {
      ttlSeconds: 300,
      now: clock.now(),
      downloadName: 'Policy.pdf',
    });
    const res = await request(app).get(pathOf(url)).responseType('blob');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe('attachment; filename=Policy.pdf');
  });

  it('serves an office file without a name as a download named after the key', async () => {
    await storage.put('orgs/o1/tickets/t1/abc.docx', Buffer.from('PK'), 'application/x');
    const res = await request(app).get(signed('orgs/o1/tickets/t1/abc.docx')).responseType('blob');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    expect(res.headers['content-disposition']).toBe('attachment; filename=abc.docx');
  });

  it('still serves an image without a download disposition', async () => {
    await storage.put('avatars/u9/a.png', png, 'image/png');
    const res = await request(app).get(signed('avatars/u9/a.png')).responseType('blob');
    expect(res.headers['content-disposition']).toBeUndefined();
  });

  it('serves a stored file with a valid signature', async () => {
    await storage.put('avatars/u1/a.png', png, 'image/png');
    const res = await request(app).get(signed('avatars/u1/a.png')).responseType('blob');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['cache-control']).toBe('private, max-age=3600');
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(Buffer.compare(res.body as Buffer, png)).toBe(0);
  });

  it('403 for a tampered signature and for an expired link', async () => {
    await storage.put('avatars/u1/b.png', png, 'image/png');
    const path = signed('avatars/u1/b.png');
    const last = path.slice(-1);
    const tampered = path.slice(0, -1) + (last === '0' ? '1' : '0');
    const bad = await request(app).get(tampered);
    expect(bad.status).toBe(403);
    expect(bad.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(bad.body).toMatchObject({ code: 'FORBIDDEN' });

    clock.advance(3 * 3600 * 1000);
    expect((await request(app).get(path)).status).toBe(403);
    clock.advance(-3 * 3600 * 1000);
  });

  it('403 (not 500) for a non-hex signature of the right length', async () => {
    const res = await request(app).get(
      `/files/avatars/u1/b.png?exp=${String(Date.now() / 1000 + 9999)}&sig=%C3%A9${'a'.repeat(63)}`,
    );
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('serves the signed download name and keeps the image content type', async () => {
    await storage.put('avatars/u1/n.png', png, 'image/png');
    const url = storage.signedUrl('avatars/u1/n.png', {
      ttlSeconds: 3600,
      now: clock.now(),
      downloadName: 'evil.html',
    });
    const res = await request(app).get(pathOf(url));
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['content-disposition']).toContain('evil.html');
  });

  it('403 when name is added or changed on a link', async () => {
    await storage.put('avatars/u1/m.png', png, 'image/png');
    const plain = signed('avatars/u1/m.png');
    expect((await request(app).get(`${plain}&name=x.html`)).status).toBe(403);
    const named = pathOf(
      storage.signedUrl('avatars/u1/m.png', {
        ttlSeconds: 3600,
        now: clock.now(),
        downloadName: 'a.png',
      }),
    );
    expect((await request(app).get(named.replace('a.png', 'b.png'))).status).toBe(403);
  });

  it('a read that fails midway ends the response instead of hanging or crashing', async () => {
    const broken = buildTestApp({
      clock,
      storage: {
        ...storage,
        open: () =>
          Promise.resolve({
            size: 100,
            body: Readable.from(
              (function* () {
                yield Buffer.alloc(10);
                throw new Error('the store went away');
              })(),
            ),
          }),
      },
    }).app;
    const url = signed('orgs/o1/documents/d1/v.pdf');
    await expect(request(broken).get(url).responseType('blob')).rejects.toThrow(
      /aborted|socket hang up/,
    );
    expect((await request(broken).get('/health')).status).toBe(200);
  });

  it('a store that cannot be reached answers 500 without a download header', async () => {
    const { app: broken } = buildTestApp({
      clock,
      storage: { ...storage, open: () => Promise.reject(new Error('connect ECONNREFUSED')) },
    });
    const res = await request(broken).get(signed('orgs/o1/documents/d1/v.pdf'));
    expect(res.status).toBe(500);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.headers['content-disposition']).toBeUndefined();
    expect(res.headers['cache-control']).toBeUndefined();
  });

  it('sends the length, so a browser can show progress', async () => {
    await storage.put('avatars/u2/a.png', png, 'image/png');
    const res = await request(app).get(signed('avatars/u2/a.png')).responseType('blob');
    expect(res.headers['content-length']).toBe(String(png.length));
  });

  it('403 when the signature params are missing', async () => {
    expect((await request(app).get('/files/avatars/u1/b.png')).status).toBe(403);
  });

  it('404 for a validly signed key that does not exist', async () => {
    const res = await request(app).get(signed('avatars/u1/missing.png'));
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('never serves a path-traversal key', async () => {
    const res = await request(app).get('/files/..%2F..%2Fetc/passwd?exp=1&sig=00');
    expect(res.status).not.toBe(200);
  });
});

describe('avatarUrl on users', () => {
  it('login response includes avatarUrl when the user has an avatar', async () => {
    const { user } = await createUser(db);
    await owner.query('update users set avatar_key = $2 where id = $1', [
      user.id,
      `avatars/${user.id}/x.png`,
    ]);
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ workspace: 'test-org', email: user.email, password: DEFAULT_PASSWORD });
    expect(res.status).toBe(200);
    expect((res.body as { user: { avatarUrl: string } }).user.avatarUrl).toMatch(
      /\/files\/avatars\//,
    );
  });

  it('avatarUrl is null without an avatar', async () => {
    const { user } = await createUser(db);
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ workspace: 'test-org', email: user.email, password: DEFAULT_PASSWORD });
    expect((res.body as { user: { avatarUrl: null } }).user.avatarUrl).toBeNull();
  });
});
