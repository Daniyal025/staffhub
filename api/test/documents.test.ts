import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import { insertSandboxOrganization } from '../src/platform/organizations.repository';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { createOrg, getPlatformTestDb, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';
import { pdfBuffer, pngBuffer } from './helpers/files';
import { removeTestStorageDir, TEST_PUBLIC_URL, TEST_STORAGE_DIR } from './helpers/storage';

const ADMIN = '/api/v1/admin/documents';
const PUBLIC = '/api/v1/documents';
const NOW = '2026-12-09T09:00:00.000Z';
const MB = 1024 * 1024;

const db = getTestDb();
const platform = getPlatformTestDb();
const scoped = db.forOrg(TEST_ORG_ID);

let clock: FixedClock;
let app: Express;
let admin: UserRow;
let erin: UserRow;
let harry: UserRow;
let itDept: string;
let policies: string;
let itGuides: string;

beforeEach(async () => {
  await truncateAll();
  removeTestStorageDir();
  clock = new FixedClock(NOW);
  ({ app } = buildTestApp({ clock }));
  const { rows } = await scoped.query<{ id: string; slug: string }>(
    `insert into departments (name, slug) values ('IT', 'it'), ('HR', 'hr') returning id, slug`,
  );
  itDept = rows.find((r) => r.slug === 'it')!.id;
  const hrDept = rows.find((r) => r.slug === 'hr')!.id;
  admin = (await createUser(db, { role: 'admin', fullName: 'Ada Admin' })).user;
  erin = (await createUser(db, { fullName: 'Erin', departmentId: itDept })).user;
  harry = (await createUser(db, { fullName: 'Harry', departmentId: hrDept })).user;
  const folders = await scoped.query<{ id: string; name: string }>(
    `insert into document_folders (name, department_id) values ('Policies', null), ('IT guides', $1)
     returning id, name`,
    [itDept],
  );
  policies = folders.rows.find((f) => f.name === 'Policies')!.id;
  itGuides = folders.rows.find((f) => f.name === 'IT guides')!.id;
});

const as = (user: UserRow) => bearerFor(user, clock.now());
const get = (url: string, user: UserRow = erin) => request(app).get(url).set(as(user));

function uploadDoc(
  fields: Record<string, string>,
  file: Buffer | null = pdfBuffer,
  name = 'Policy.pdf',
  user: UserRow = admin,
) {
  clock.advance(1000);
  let req = request(app).post(ADMIN).set(as(user));
  for (const [key, value] of Object.entries(fields)) req = req.field(key, value);
  return file ? req.attach('file', file, name) : req;
}

const addVersion = (id: string, file: Buffer, name: string, user: UserRow = admin) => {
  clock.advance(1000);
  return request(app).post(`${ADMIN}/${id}/versions`).set(as(user)).attach('file', file, name);
};

function storedDocumentFiles(orgId: string = TEST_ORG_ID): string[] {
  const dir = join(TEST_STORAGE_DIR, 'orgs', orgId, 'documents');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((doc) => readdirSync(join(dir, doc)));
}

interface VersionBody {
  id: string;
  versionNo: number;
  fileName: string;
  mime: string;
  sizeBytes: number;
}

interface DocumentBody {
  id: string;
  title: string;
  description: string;
  folder: { id: string; name: string } | null;
  department: { id: string; name: string } | null;
  current: VersionBody;
  versions?: VersionBody[];
  updatedAt: string;
}

const titles = async (query: string, user: UserRow = erin): Promise<string[]> =>
  ((await get(`${PUBLIC}${query}`, user).expect(200)).body as { items: DocumentBody[] }).items.map(
    (d) => d.title,
  );

describe('documents', () => {
  it('an admin uploads a PDF into a folder; everyone allowed lists it, reads it and gets a download link that opens as an attachment', async () => {
    const res = await uploadDoc({
      title: 'Leave policy',
      description: 'How leave works',
      folderId: policies,
    }).expect(201);
    const created = res.body as DocumentBody;
    expect(created).toEqual({
      id: expect.any(String),
      title: 'Leave policy',
      description: 'How leave works',
      folder: { id: policies, name: 'Policies' },
      department: null,
      current: {
        id: expect.any(String),
        versionNo: 1,
        fileName: 'Policy.pdf',
        mime: 'application/pdf',
        sizeBytes: pdfBuffer.length,
        uploadedBy: expect.objectContaining({ id: admin.id }),
        createdAt: clock.now().toISOString(),
      },
      versions: [expect.objectContaining({ versionNo: 1 })],
      updatedAt: clock.now().toISOString(),
    });

    expect(await titles(`?folderId=${policies}`)).toEqual(['Leave policy']);
    expect(await titles(`?folderId=${policies}`, harry)).toEqual(['Leave policy']);
    const listed = (
      (await get(`${PUBLIC}?folderId=${policies}`).expect(200)).body as {
        items: DocumentBody[];
      }
    ).items[0]!;
    expect(listed).not.toHaveProperty('versions');
    await get(`${PUBLIC}/${created.id}`).expect(200);

    const link = (await get(`${PUBLIC}/${created.id}/download`).expect(200)).body as {
      url: string;
      fileName: string;
      expiresAt: string;
    };
    expect(link.fileName).toBe('Policy.pdf');
    expect(link.expiresAt).toBe(new Date(clock.now().getTime() + 300_000).toISOString());
    const file = await request(app)
      .get(link.url.slice(TEST_PUBLIC_URL.length))
      .responseType('blob')
      .expect(200);
    expect(file.headers['content-disposition']).toBe('attachment; filename=Policy.pdf');
    expect(file.headers['content-type']).toBe('application/pdf');

    const { rows } = await scoped.query<{ action: string }>(
      `select action from audit_log where entity_type = 'document'`,
    );
    expect(rows).toEqual([{ action: 'document.created' }]);
  });

  it('a new version keeps the old ones: versions 2 and 1, newest first, and download?versionId gives version 1', async () => {
    const doc = (await uploadDoc({ title: 'Handbook' }, pdfBuffer, 'v1.pdf').expect(201))
      .body as DocumentBody;
    const v1 = doc.current.id;
    const updated = (await addVersion(doc.id, pngBuffer, 'v2.png').expect(201))
      .body as DocumentBody;
    expect(updated.current).toMatchObject({ versionNo: 2, fileName: 'v2.png', mime: 'image/png' });
    expect(updated.versions!.map((v) => v.versionNo)).toEqual([2, 1]);

    const current = (await get(`${PUBLIC}/${doc.id}/download`).expect(200)).body as {
      fileName: string;
    };
    expect(current.fileName).toBe('v2.png');
    const old = (await get(`${PUBLIC}/${doc.id}/download?versionId=${v1}`).expect(200)).body as {
      fileName: string;
    };
    expect(old.fileName).toBe('v1.pdf');
    expect(storedDocumentFiles()).toHaveLength(2);
    const { rows } = await scoped.query<{ action: string }>(
      `select action from audit_log where entity_type = 'document' order by at`,
    );
    expect(rows.map((r) => r.action)).toEqual(['document.created', 'document.version_added']);
  });

  it('an employee of another department gets 404 on a scoped document, its download, and never sees it in lists or q', async () => {
    const doc = (await uploadDoc({ title: 'VPN setup', folderId: itGuides }).expect(201))
      .body as DocumentBody;
    expect(doc.department).toEqual({ id: itDept, name: 'IT' });
    await get(`${PUBLIC}/${doc.id}`).expect(200);
    await get(`${PUBLIC}/${doc.id}`, harry).expect(404);
    await get(`${PUBLIC}/${doc.id}/download`, harry).expect(404);
    expect(await titles(`?folderId=${itGuides}`, harry)).toEqual([]);
    expect(await titles('?q=vpn', harry)).toEqual([]);
    expect(await titles('?q=vpn')).toEqual(['VPN setup']);
    expect(await titles('?q=vpn', admin)).toEqual(['VPN setup']);
  });

  it('neither folderId nor q lists the root; q ranks by title and description', async () => {
    await uploadDoc({
      title: 'Laptop guide',
      description: 'Includes the VPN',
      folderId: policies,
    }).expect(201);
    await uploadDoc({ title: 'VPN setup', description: 'How to set up the VPN' }).expect(201);
    await uploadDoc({ title: 'Holidays' }).expect(201);
    expect(await titles('')).toEqual(['Holidays', 'VPN setup']);
    expect(await titles('?q=vpn')).toEqual(['VPN setup', 'Laptop guide']);
    expect(await titles(`?q=vpn&folderId=${policies}`)).toEqual(['Laptop guide']);
    await get(`${PUBLIC}?folderId=not-a-uuid`).expect(400);
  });

  it('moving a document into a scoped folder scopes it', async () => {
    const doc = (await uploadDoc({ title: 'Wifi' }).expect(201)).body as DocumentBody;
    await get(`${PUBLIC}/${doc.id}`, harry).expect(200);
    const moved = (
      await request(app)
        .patch(`${ADMIN}/${doc.id}`)
        .set(as(admin))
        .send({ folderId: itGuides, title: 'Wifi guide' })
        .expect(200)
    ).body as DocumentBody;
    expect(moved).toMatchObject({
      title: 'Wifi guide',
      folder: { id: itGuides, name: 'IT guides' },
      department: { id: itDept, name: 'IT' },
    });
    await get(`${PUBLIC}/${doc.id}`, harry).expect(404);
    const back = (
      await request(app)
        .patch(`${ADMIN}/${doc.id}`)
        .set(as(admin))
        .send({ folderId: null })
        .expect(200)
    ).body as DocumentBody;
    expect(back).toMatchObject({ folder: null, department: null });
    await request(app)
      .patch(`${ADMIN}/${doc.id}`)
      .set(as(admin))
      .send({ folderId: '00000000-0000-4000-8000-000000000099' })
      .expect(422);
  });

  it("deleting a document removes its row and every version's file", async () => {
    const doc = (await uploadDoc({ title: 'Old' }).expect(201)).body as DocumentBody;
    await addVersion(doc.id, pdfBuffer, 'v2.pdf').expect(201);
    expect(storedDocumentFiles()).toHaveLength(2);
    await request(app).delete(`${ADMIN}/${doc.id}`).set(as(admin)).expect(204);
    expect(storedDocumentFiles()).toEqual([]);
    await get(`${PUBLIC}/${doc.id}`, admin).expect(404);
    await request(app).delete(`${ADMIN}/${doc.id}`).set(as(admin)).expect(404);
    const { rows } = await scoped.query('select 1 from document_versions');
    expect(rows).toHaveLength(0);
  });

  it('an unsupported file answers 415, a file over 20 MB 413, a sandbox file over 1 MB 413, and an upload past the quota 413 STORAGE_QUOTA_EXCEEDED, all leaving no file', async () => {
    await uploadDoc(
      { title: 'Page' },
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      'a.pdf',
    ).expect(415);
    await uploadDoc({ title: 'Big' }, Buffer.concat([pdfBuffer, Buffer.alloc(20 * MB)])).expect(
      413,
    );
    await platform.query('update organizations set storage_quota_bytes = $2 where id = $1', [
      TEST_ORG_ID,
      pdfBuffer.length + 5,
    ]);
    const doc = (await uploadDoc({ title: 'Fits' }).expect(201)).body as DocumentBody;
    const over = await uploadDoc({ title: 'Too much' }).expect(413);
    expect(over.body).toMatchObject({ code: 'STORAGE_QUOTA_EXCEEDED' });
    await addVersion(doc.id, pdfBuffer, 'v2.pdf').expect(413);
    expect(storedDocumentFiles()).toHaveLength(1);

    const sandbox = await insertSandboxOrganization(platform, {
      slug: 'demo-docs1',
      name: 'Demo',
      expiresAt: new Date(Date.parse(NOW) + 3_600_000),
      maxUsers: 100,
    });
    const demoAdmin = (await createUser(db, { orgId: sandbox.id, role: 'admin' })).user;
    const big = await uploadDoc(
      { title: 'Big' },
      Buffer.concat([pdfBuffer, Buffer.alloc(1.5 * MB)]),
      'big.pdf',
      demoAdmin,
    ).expect(413);
    expect(big.body).toMatchObject({ code: 'FILE_TOO_LARGE' });
    expect(storedDocumentFiles(sandbox.id)).toEqual([]);
  });

  it('a missing title answers 400 at title; an unknown folder answers 422 at folderId', async () => {
    const res = await uploadDoc({}).expect(400);
    expect(res.body).toMatchObject({ errors: [expect.objectContaining({ path: 'title' })] });
    const folder = await uploadDoc({
      title: 'X',
      folderId: '00000000-0000-4000-8000-000000000099',
    }).expect(422);
    expect(folder.body).toMatchObject({ errors: [expect.objectContaining({ path: 'folderId' })] });
    const noFile = await uploadDoc({ title: 'X' }, null).expect(400);
    expect(noFile.body).toMatchObject({ errors: [expect.objectContaining({ path: 'file' })] });
    expect(storedDocumentFiles()).toEqual([]);
    await addVersion('00000000-0000-4000-8000-000000000099', pdfBuffer, 'a.pdf').expect(404);
  });

  it('download with a versionId from another document answers 404', async () => {
    const a = (await uploadDoc({ title: 'A' }).expect(201)).body as DocumentBody;
    const b = (await uploadDoc({ title: 'B' }).expect(201)).body as DocumentBody;
    await get(`${PUBLIC}/${a.id}/download?versionId=${b.current.id}`).expect(404);
  });

  it("download with another workspace's versionId answers 404", async () => {
    const a = (await uploadDoc({ title: 'A' }).expect(201)).body as DocumentBody;
    const other = await createOrg({ slug: 'other-docs' });
    const versionId = await db.forOrg(other.id).withTransaction(async (tx) => {
      const doc = await tx.query<{ id: string }>(
        `insert into documents (title) values ('Theirs') returning id`,
      );
      const version = await tx.query<{ id: string }>(
        `insert into document_versions (document_id, version_no, storage_key, file_name, mime, size_bytes)
         values ($1, 1, $2, 't.pdf', 'application/pdf', 10) returning id`,
        [doc.rows[0]!.id, `orgs/${other.id}/documents/${doc.rows[0]!.id}/t.pdf`],
      );
      return version.rows[0]!.id;
    });
    await get(`${PUBLIC}/${a.id}/download?versionId=${versionId}`).expect(404);
  });

  it('an employee gets 403 on every admin document route', async () => {
    const doc = (await uploadDoc({ title: 'A' }).expect(201)).body as DocumentBody;
    await uploadDoc({ title: 'Mine' }, pdfBuffer, 'a.pdf', erin).expect(403);
    await request(app).patch(`${ADMIN}/${doc.id}`).set(as(erin)).send({ title: 'X' }).expect(403);
    await addVersion(doc.id, pdfBuffer, 'v.pdf', erin).expect(403);
    await request(app).delete(`${ADMIN}/${doc.id}`).set(as(erin)).expect(403);
  });
});
