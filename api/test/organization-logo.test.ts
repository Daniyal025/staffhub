import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getOwnerTestDb, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';
import { jpegBuffer, pngBuffer } from './helpers/files';
import { TEST_STORAGE_DIR } from './helpers/storage';

const db = getTestDb();
const owner = getOwnerTestDb();
const { app } = buildTestApp();
const LOGO = '/api/v1/admin/organization/logo';

let ownerUser: UserRow;
let admin: UserRow;
let employee: UserRow;

beforeEach(async () => {
  await truncateAll();
  rmSync(join(TEST_STORAGE_DIR, 'orgs', TEST_ORG_ID, 'logo'), { recursive: true, force: true });
  ownerUser = (await createUser(db, { role: 'owner', email: 'owner@acme.test' })).user;
  admin = (await createUser(db, { role: 'admin', email: 'admin@acme.test' })).user;
  employee = (await createUser(db, { email: 'eve@acme.test' })).user;
});

async function logoKey(): Promise<string | null> {
  const { rows } = await owner.query<{ logo_key: string | null }>(
    'select logo_key from organizations where id = $1',
    [TEST_ORG_ID],
  );
  return rows[0]?.logo_key ?? null;
}

function logoFiles(): string[] {
  const dir = join(TEST_STORAGE_DIR, 'orgs', TEST_ORG_ID, 'logo');
  return existsSync(dir) ? readdirSync(dir) : [];
}

const auditActions = async (): Promise<string[]> =>
  (await owner.query<{ action: string }>('select action from audit_log')).rows
    .map((r) => r.action)
    .sort();

const upload = (file: Buffer, name = 'logo.png', as: UserRow = ownerUser): request.Test =>
  request(app).put(LOGO).set(bearerFor(as)).attach('logo', file, name);

describe('the organisation logo', () => {
  it('the owner uploads a PNG logo; GET /organization then returns a signed logoUrl that serves the bytes', async () => {
    const put = await upload(pngBuffer).expect(200);
    expect(put.body).toMatchObject({ id: TEST_ORG_ID, logoUrl: expect.any(String) });
    expect(await logoKey()).toMatch(new RegExp(`^orgs/${TEST_ORG_ID}/logo/[0-9a-f-]{36}\\.png$`));

    const org = await request(app).get('/api/v1/organization').set(bearerFor(employee)).expect(200);
    const url = new URL((org.body as { logoUrl: string }).logoUrl);
    const file = await request(app)
      .get(url.pathname + url.search)
      .responseType('blob');
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
  });

  it('uploading again replaces it and the old file is deleted after commit', async () => {
    await upload(pngBuffer).expect(200);
    const first = await logoKey();
    await upload(jpegBuffer, 'logo.jpg').expect(200);
    const second = await logoKey();
    expect(second).not.toBe(first);
    expect(second).toMatch(/\.jpg$/);
    expect(logoFiles()).toEqual([second!.split('/').pop()]);
  });

  it('DELETE removes it: logoUrl null and the file gone', async () => {
    await upload(pngBuffer).expect(200);
    const res = await request(app).delete(LOGO).set(bearerFor(ownerUser)).expect(200);
    expect(res.body).toMatchObject({ id: TEST_ORG_ID, logoUrl: null });
    expect(await logoKey()).toBeNull();
    expect(logoFiles()).toEqual([]);
    const org = await request(app).get('/api/v1/organization').set(bearerFor(admin)).expect(200);
    expect(org.body).toMatchObject({ logoUrl: null });
  });

  it('an admin gets 403 FORBIDDEN; an employee gets 403 FORBIDDEN', async () => {
    for (const who of [admin, employee]) {
      const put = await upload(pngBuffer, 'logo.png', who).expect(403);
      expect(put.body).toMatchObject({ code: 'FORBIDDEN' });
      const del = await request(app).delete(LOGO).set(bearerFor(who)).expect(403);
      expect(del.body).toMatchObject({ code: 'FORBIDDEN' });
    }
    expect(await logoKey()).toBeNull();
  });

  it('a non-image answers 415 UNSUPPORTED_FILE_TYPE (same rule as avatars) and stores nothing', async () => {
    const res = await upload(Buffer.from('MZ\x90\x00 not an image'), 'x.png').expect(415);
    expect(res.body).toMatchObject({ code: 'UNSUPPORTED_FILE_TYPE' });
    expect(await logoKey()).toBeNull();
    expect(logoFiles()).toEqual([]);
  });

  it('writes organization.logo_changed and organization.logo_removed audit rows', async () => {
    await upload(pngBuffer).expect(200);
    await request(app).delete(LOGO).set(bearerFor(ownerUser)).expect(200);
    expect(await auditActions()).toEqual([
      'organization.logo_changed',
      'organization.logo_removed',
    ]);
  });
});
