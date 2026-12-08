import request from 'supertest';
import type { Express } from 'express';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { FixedClock } from '../src/lib/clock';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { createOrg, getPlatformTestDb, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';
import { pngBuffer } from './helpers/files';
import { TEST_STORAGE_DIR } from './helpers/storage';

const BASE = '/api/v1/admin/posts';
const NOW = '2026-12-10T09:00:00.000Z';
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

const db = getTestDb();
const platform = getPlatformTestDb();

let clock: FixedClock;
let app: Express;
let admin: UserRow;

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(NOW);
  ({ app } = buildTestApp({ clock }));
  admin = (await createUser(db, { role: 'admin', email: 'ada@staffhub.test' })).user;
});

const as = (user: UserRow) => bearerFor(user, clock.now());

async function createPost(user: UserRow = admin): Promise<string> {
  const res = await request(app)
    .post(BASE)
    .set(as(user))
    .send({ kind: 'news', title: 'Canteen reopens' })
    .expect(201);
  return (res.body as { id: string }).id;
}

const upload = (id: string, file: Buffer, name = 'cover.png', user: UserRow = admin) =>
  request(app).put(`${BASE}/${id}/cover`).set(as(user)).attach('cover', file, name);

function coverFiles(orgId: string, postId: string): string[] {
  const dir = join(TEST_STORAGE_DIR, `orgs/${orgId}/posts/${postId}`);
  return existsSync(dir) ? readdirSync(dir) : [];
}

async function coverKey(orgId: string, postId: string): Promise<string | null> {
  const { rows } = await db
    .forOrg(orgId)
    .query<{ cover_key: string | null }>('select cover_key from posts where id = $1', [postId]);
  return rows[0]?.cover_key ?? null;
}

async function lastAudit(): Promise<string | undefined> {
  const { rows } = await db
    .forOrg(TEST_ORG_ID)
    .query<{ action: string }>(
      `select action from audit_log where entity_type = 'post' order by at desc, action limit 1`,
    );
  return rows[0]?.action;
}

describe('PUT /api/v1/admin/posts/:id/cover', () => {
  it("uploads a PNG cover, returns a signed URL and stores it under the post's folder", async () => {
    const id = await createPost();
    clock.advance(1000);
    const res = await upload(id, pngBuffer).expect(200);
    const key = await coverKey(TEST_ORG_ID, id);
    expect(key).toMatch(new RegExp(`^orgs/${TEST_ORG_ID}/posts/${id}/[0-9a-f-]{36}\\.png$`));
    expect(res.body.coverUrl).toEqual(expect.stringContaining(key!));
    expect(coverFiles(TEST_ORG_ID, id)).toHaveLength(1);
    expect(await lastAudit()).toBe('post.cover_updated');

    const detail = await request(app).get(`${BASE}/${id}`).set(as(admin)).expect(200);
    expect(detail.body.coverUrl).toEqual(expect.any(String));
  });

  it('replacing a cover deletes the old file after the new one is saved', async () => {
    const id = await createPost();
    await upload(id, pngBuffer).expect(200);
    const first = await coverKey(TEST_ORG_ID, id);
    await upload(id, pngBuffer).expect(200);
    const second = await coverKey(TEST_ORG_ID, id);
    expect(second).not.toBe(first);
    expect(coverFiles(TEST_ORG_ID, id)).toEqual([second!.split('/').at(-1)]);
  });

  it('a text file answers 415 UNSUPPORTED_FILE_TYPE and stores nothing', async () => {
    const id = await createPost();
    const res = await upload(id, Buffer.from('not an image'), 'notes.png').expect(415);
    expect(res.body.code).toBe('UNSUPPORTED_FILE_TYPE');
    expect(coverFiles(TEST_ORG_ID, id)).toEqual([]);
    expect(await coverKey(TEST_ORG_ID, id)).toBeNull();
  });

  it('a file over 2 MB answers 413', async () => {
    const id = await createPost();
    const big = Buffer.concat([pngBuffer, Buffer.alloc(2 * 1024 * 1024)]);
    const res = await upload(id, big).expect(413);
    expect(res.body.code).toBe('FILE_TOO_LARGE');
    expect(coverFiles(TEST_ORG_ID, id)).toEqual([]);
  });

  it('in a sandbox a 1.5 MB cover answers 413', async () => {
    const sandbox = await createOrg({ slug: 'demo-covers1' });
    await platform.query(
      `update organizations set is_sandbox = true, expires_at = $2 where id = $1`,
      [sandbox.id, new Date(Date.parse(NOW) + 3_600_000)],
    );
    const sandboxAdmin = (await createUser(db, { orgId: sandbox.id, role: 'admin' })).user;
    const id = await createPost(sandboxAdmin);
    const big = Buffer.concat([pngBuffer, Buffer.alloc(1_572_864 - pngBuffer.length)]);
    const res = await upload(id, big, 'big.png', sandboxAdmin).expect(413);
    expect(res.body.code).toBe('FILE_TOO_LARGE');
    expect(coverFiles(sandbox.id, id)).toEqual([]);
  });

  it('a cover for an unknown post answers 404 and leaves no file behind', async () => {
    await upload(UNKNOWN_ID, pngBuffer).expect(404);
    expect(coverFiles(TEST_ORG_ID, UNKNOWN_ID)).toEqual([]);
  });

  it('requires the multipart field, and an unknown post answers 404 without one', async () => {
    const id = await createPost();
    const res = await request(app).put(`${BASE}/${id}/cover`).set(as(admin)).expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    await request(app).put(`${BASE}/${UNKNOWN_ID}/cover`).set(as(admin)).expect(404);
  });
});

describe('removing covers', () => {
  it('removing the cover clears it, deletes the file and records post.cover_removed', async () => {
    const id = await createPost();
    await upload(id, pngBuffer).expect(200);
    clock.advance(1000);
    await request(app).delete(`${BASE}/${id}/cover`).set(as(admin)).expect(204);
    expect(await coverKey(TEST_ORG_ID, id)).toBeNull();
    expect(coverFiles(TEST_ORG_ID, id)).toEqual([]);
    expect(await lastAudit()).toBe('post.cover_removed');
    // Having no cover is fine.
    await request(app).delete(`${BASE}/${id}/cover`).set(as(admin)).expect(204);
    await request(app).delete(`${BASE}/${UNKNOWN_ID}/cover`).set(as(admin)).expect(404);
  });

  it('deleting a post deletes its cover file', async () => {
    const id = await createPost();
    await upload(id, pngBuffer).expect(200);
    await request(app).delete(`${BASE}/${id}`).set(as(admin)).expect(204);
    expect(coverFiles(TEST_ORG_ID, id)).toEqual([]);
  });

  it("an admin of another workspace cannot set or remove this post's cover", async () => {
    const id = await createPost();
    await upload(id, pngBuffer).expect(200);
    const key = await coverKey(TEST_ORG_ID, id);

    const other = await createOrg({ slug: 'other-org' });
    const otherAdmin = (await createUser(db, { orgId: other.id, role: 'admin' })).user;
    await upload(id, pngBuffer, 'cover.png', otherAdmin).expect(404);
    await request(app).delete(`${BASE}/${id}/cover`).set(as(otherAdmin)).expect(404);

    expect(await coverKey(TEST_ORG_ID, id)).toBe(key);
    expect(coverFiles(TEST_ORG_ID, id)).toEqual([key!.split('/').at(-1)]);
    expect(coverFiles(other.id, id)).toEqual([]);
  });
});
