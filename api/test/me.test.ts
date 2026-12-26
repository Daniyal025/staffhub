import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getOwnerTestDb, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';
import { jpegBuffer, pngBuffer } from './helpers/files';
import { TEST_STORAGE_DIR } from './helpers/storage';

const db = getTestDb();
const owner = getOwnerTestDb();
const { app, deps } = buildTestApp();

let me: Awaited<ReturnType<typeof createUser>>['user'];
let auth: { Authorization: string };

beforeEach(async () => {
  await truncateAll();
  me = (await createUser(db)).user;
  auth = bearerFor(me);
});

async function avatarKey(): Promise<string | null> {
  const { rows } = await owner.query<{ avatar_key: string | null }>(
    'select avatar_key from users where id = $1',
    [me.id],
  );
  return rows[0]?.avatar_key ?? null;
}

function filesFor(userId: string): string[] {
  const dir = join(TEST_STORAGE_DIR, 'orgs', TEST_ORG_ID, 'avatars', userId);
  return existsSync(dir) ? readdirSync(dir) : [];
}

const auditActions = async (): Promise<string[]> =>
  (await owner.query<{ action: string }>('select action from audit_log')).rows
    .map((r) => r.action)
    .sort();

describe('PATCH /api/v1/me/profile', () => {
  it('requires authentication', async () => {
    await request(app).patch('/api/v1/me/profile').send({ phone: '1' }).expect(401);
  });

  it('updates own contact details and audits the change', async () => {
    const res = await request(app)
      .patch('/api/v1/me/profile')
      .set(auth)
      .send({ phone: ' +1 (555) 010-0100 ', extension: '4021', location: ' Floor 2 ' })
      .expect(200);
    expect(res.body).toMatchObject({
      id: me.id,
      phone: '+1 (555) 010-0100',
      extension: '4021',
      location: 'Floor 2',
      directReports: [],
      manager: null,
    });
    const { rows } = await owner.query<{ actor_id: string; entity_id: string; changes: unknown }>(
      `select actor_id, entity_id, changes from audit_log where action = 'user.profile_updated'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_id: me.id,
      entity_id: me.id,
      changes: {
        before: { phone: null, extension: null, location: null },
        after: { phone: '+1 (555) 010-0100', extension: '4021', location: 'Floor 2' },
      },
    });
  });

  it('leaves omitted fields alone, clears with null or an empty string', async () => {
    await request(app)
      .patch('/api/v1/me/profile')
      .set(auth)
      .send({ phone: '555', location: 'HQ' })
      .expect(200);
    const res = await request(app)
      .patch('/api/v1/me/profile')
      .set(auth)
      .send({ phone: '', location: null })
      .expect(200);
    expect(res.body).toMatchObject({ phone: null, location: null });
  });

  it('writes no audit row when nothing changed', async () => {
    await request(app).patch('/api/v1/me/profile').set(auth).send({ phone: '555' }).expect(200);
    await request(app).patch('/api/v1/me/profile').set(auth).send({ phone: '555' }).expect(200);
    await request(app).patch('/api/v1/me/profile').set(auth).send({}).expect(200);
    expect(await auditActions()).toEqual(['user.profile_updated']);
  });

  it('rejects letters in phone, long values and non-digit extensions', async () => {
    for (const body of [
      { phone: 'call me' },
      { phone: '1'.repeat(31) },
      { extension: '12a' },
      { extension: '1'.repeat(11) },
      { location: 'x'.repeat(81) },
      { phone: 5 },
    ]) {
      const res = await request(app).patch('/api/v1/me/profile').set(auth).send(body).expect(400);
      expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    }
  });

  it('ignores attempts to change other fields', async () => {
    await request(app)
      .patch('/api/v1/me/profile')
      .set(auth)
      .send({ role: 'admin', fullName: 'Hacked', phone: '1' })
      .expect(200);
    const { rows } = await owner.query<{ role: string; full_name: string }>(
      'select role, full_name from users where id = $1',
      [me.id],
    );
    expect(rows[0]).toMatchObject({ role: 'employee', full_name: me.fullName });
  });
});

describe('PUT /api/v1/me/avatar', () => {
  it('requires authentication', async () => {
    await request(app).put('/api/v1/me/avatar').attach('avatar', pngBuffer, 'me.png').expect(401);
  });

  it('a new avatar is stored under orgs/<orgId>/', async () => {
    await request(app)
      .put('/api/v1/me/avatar')
      .set(auth)
      .attach('avatar', pngBuffer, 'me.png')
      .expect(200);
    const { rows } = await getOwnerTestDb().query<{ avatar_key: string }>(
      'select avatar_key from users where id = $1',
      [me.id],
    );
    const key = rows[0]?.avatar_key ?? '';
    expect(key.startsWith(`orgs/${TEST_ORG_ID}/`)).toBe(true);
  });

  it('uploads a PNG avatar and returns a working signed URL', async () => {
    const res = await request(app)
      .put('/api/v1/me/avatar')
      .set(auth)
      .attach('avatar', pngBuffer, 'me.png')
      .expect(200);
    const url = new URL((res.body as { avatarUrl: string }).avatarUrl);
    const key = await avatarKey();
    expect(key).toMatch(new RegExp(`^orgs/${TEST_ORG_ID}/avatars/${me.id}/[0-9a-f-]{36}\\.png$`));
    const file = await request(app)
      .get(url.pathname + url.search)
      .responseType('blob');
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(await auditActions()).toEqual(['user.avatar_updated']);
    const { rows } = await owner.query<{ changes: unknown }>('select changes from audit_log');
    expect(JSON.stringify(rows[0]?.changes)).not.toContain('http');
  });

  it('derives the type from the bytes, not the file name or content type', async () => {
    await request(app)
      .put('/api/v1/me/avatar')
      .set(auth)
      .attach('avatar', jpegBuffer, { filename: 'photo.png', contentType: 'image/png' })
      .expect(200);
    expect(await avatarKey()).toMatch(/\.jpg$/);
  });

  it('415 for a non-image renamed to .png, and nothing is stored', async () => {
    const res = await request(app)
      .put('/api/v1/me/avatar')
      .set(auth)
      .attach('avatar', Buffer.from('MZ\x90\x00 not an image'), {
        filename: 'x.png',
        contentType: 'image/png',
      })
      .expect(415);
    expect(res.body).toMatchObject({ code: 'UNSUPPORTED_FILE_TYPE' });
    expect(await avatarKey()).toBeNull();
    expect(filesFor(me.id)).toEqual([]);
    expect(await auditActions()).toEqual([]);
  });

  it('413 above 2 MB', async () => {
    const big = Buffer.concat([pngBuffer, Buffer.alloc(2 * 1024 * 1024)]);
    const res = await request(app)
      .put('/api/v1/me/avatar')
      .set(auth)
      .attach('avatar', big, 'big.png')
      .expect(413);
    expect(res.body).toMatchObject({ code: 'FILE_TOO_LARGE' });
    expect(filesFor(me.id)).toEqual([]);
  });

  it('400 with no file, the wrong field name or more than one file', async () => {
    const none = await request(app).put('/api/v1/me/avatar').set(auth).expect(400);
    expect(none.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    await request(app).put('/api/v1/me/avatar').set(auth).field('note', 'hi').expect(400);
    const wrongField = await request(app)
      .put('/api/v1/me/avatar')
      .set(auth)
      .attach('photo', pngBuffer, 'me.png')
      .expect(400);
    expect(wrongField.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    await request(app)
      .put('/api/v1/me/avatar')
      .set(auth)
      .attach('avatar', pngBuffer, 'a.png')
      .attach('avatar', pngBuffer, 'b.png')
      .expect(400);
    expect(filesFor(me.id)).toEqual([]);
  });

  it('400 when many or large text fields accompany the file, and nothing is stored', async () => {
    let many = request(app).put('/api/v1/me/avatar').set(auth);
    for (let i = 0; i < 50; i++) many = many.field(`f${String(i)}`, 'x');
    const res = await many.attach('avatar', pngBuffer, 'a.png').expect(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    await request(app)
      .put('/api/v1/me/avatar')
      .set(auth)
      .field('note', 'x'.repeat(5000))
      .attach('avatar', pngBuffer, 'a.png')
      .expect(400);
    await request(app)
      .put('/api/v1/me/avatar')
      .set(auth)
      .field('note', 'hi')
      .attach('avatar', pngBuffer, 'a.png')
      .expect(400);
    expect(filesFor(me.id)).toEqual([]);
    expect(await avatarKey()).toBeNull();
  });

  it('replacing an avatar deletes the old file', async () => {
    await request(app)
      .put('/api/v1/me/avatar')
      .set(auth)
      .attach('avatar', pngBuffer, 'a.png')
      .expect(200);
    const first = await avatarKey();
    await request(app)
      .put('/api/v1/me/avatar')
      .set(auth)
      .attach('avatar', jpegBuffer, 'b.jpg')
      .expect(200);
    const second = await avatarKey();
    expect(second).not.toBe(first);
    expect(filesFor(me.id)).toEqual([second?.split('/').pop()]);
  });

  it('removes the new file when the database update fails', async () => {
    const failing = buildTestApp({
      db: {
        ...db,
        forOrg: (orgId) => ({
          ...db.forOrg(orgId),
          withTransaction: () => Promise.reject(new Error('boom')),
        }),
      },
    });
    await request(failing.app)
      .put('/api/v1/me/avatar')
      .set(auth)
      .attach('avatar', pngBuffer, 'a.png')
      .expect(500);
    expect(filesFor(me.id)).toEqual([]);
  });

  it('still succeeds when deleting the old file fails', async () => {
    await request(app).put('/api/v1/me/avatar').set(auth).attach('avatar', pngBuffer, 'a.png');
    const flaky = buildTestApp({
      storage: {
        put: deps.storage.put.bind(deps.storage),
        signedUrl: deps.storage.signedUrl.bind(deps.storage),
        open: deps.storage.open.bind(deps.storage),
        delete: () => Promise.reject(new Error('disk gone')),
        deletePrefix: deps.storage.deletePrefix.bind(deps.storage),
        usage: deps.storage.usage.bind(deps.storage),
      },
    });
    await request(flaky.app)
      .put('/api/v1/me/avatar')
      .set(auth)
      .attach('avatar', jpegBuffer, 'b.jpg')
      .expect(200);
    expect(await avatarKey()).toMatch(/\.jpg$/);
  });
});

describe('DELETE /api/v1/me/avatar', () => {
  it('requires authentication', async () => {
    await request(app).delete('/api/v1/me/avatar').expect(401);
  });

  it('clears the avatar, removes the file and is idempotent', async () => {
    await request(app).put('/api/v1/me/avatar').set(auth).attach('avatar', pngBuffer, 'a.png');
    expect(filesFor(me.id)).toHaveLength(1);
    await request(app).delete('/api/v1/me/avatar').set(auth).expect(204);
    expect(await avatarKey()).toBeNull();
    expect(filesFor(me.id)).toEqual([]);
    await request(app).delete('/api/v1/me/avatar').set(auth).expect(204);
    expect(await auditActions()).toEqual(['user.avatar_removed', 'user.avatar_updated']);
  });
});
