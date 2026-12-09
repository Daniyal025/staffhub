import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import type { Express } from 'express';
import { FixedClock } from '../src/lib/clock';
import { insertSandboxOrganization } from '../src/platform/organizations.repository';
import type { UserRow } from '../src/modules/users/users.types';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { getPlatformTestDb, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { createUser } from './helpers/factories';
import { pdfBuffer, pngBuffer } from './helpers/files';
import { TEST_PUBLIC_URL, TEST_STORAGE_DIR } from './helpers/storage';

const BASE = '/api/v1/helpdesk/tickets';
const NOW = '2026-12-09T09:00:00.000Z';
const MB = 1024 * 1024;

const db = getTestDb();
const platform = getPlatformTestDb();

let clock: FixedClock;
let app: Express;
let ada: UserRow;
let bea: UserRow;
let erin: UserRow;
let colin: UserRow;
let ticketId: string;

/** Inserts a category and a ticket raised by `requester` in the given workspace. */
async function seedTicket(orgId: string, requester: UserRow, status = 'open'): Promise<string> {
  return db.forOrg(orgId).withTransaction(async (tx) => {
    const category = await tx.query<{ id: string }>(
      `insert into ticket_categories (name) values ('IT ' || gen_random_uuid()) returning id`,
    );
    const ticket = await tx.query<{ id: string }>(
      `insert into tickets (number, requester_id, category_id, priority, subject, description, due_at, status)
       values ((select coalesce(max(number), 1000) + 1 from tickets), $1, $2, 'medium', 'Printer', 'Jams', $3, $4)
       returning id`,
      [requester.id, category.rows[0]!.id, NOW, status],
    );
    return ticket.rows[0]!.id;
  });
}

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(NOW);
  ({ app } = buildTestApp({ clock }));
  ada = (await createUser(db, { role: 'admin', fullName: 'Ada Admin' })).user;
  bea = (await createUser(db, { role: 'admin', fullName: 'Bea Admin' })).user;
  erin = (await createUser(db, { fullName: 'Erin' })).user;
  colin = (await createUser(db, { fullName: 'Colin' })).user;
  ticketId = await seedTicket(TEST_ORG_ID, erin);
});

const as = (user: UserRow) => bearerFor(user, clock.now());
const upload = (id: string, file: Buffer, name: string, user: UserRow = erin) => {
  clock.advance(1000);
  return request(app).post(`${BASE}/${id}/attachments`).set(as(user)).attach('file', file, name);
};

function storedFiles(orgId: string, id: string): string[] {
  const dir = join(TEST_STORAGE_DIR, 'orgs', orgId, 'tickets', id);
  return existsSync(dir) ? readdirSync(dir) : [];
}

const attachmentCount = async (orgId = TEST_ORG_ID): Promise<number> =>
  (await db.forOrg(orgId).query<{ n: number }>('select count(*)::int as n from ticket_attachments'))
    .rows[0]!.n;

interface AttachmentBody {
  id: string;
  fileName: string;
  mime: string;
  sizeBytes: number;
  uploadedBy: { id: string } | null;
  createdAt: string;
  downloadUrl: string;
}

describe('ticket attachments', () => {
  it('the requester attaches a PDF; the list gives a signed download link with the file name', async () => {
    const res = await upload(ticketId, pdfBuffer, 'Invoice.pdf').expect(201);
    const created = res.body as AttachmentBody;
    expect(created).toEqual({
      id: expect.any(String),
      fileName: 'Invoice.pdf',
      mime: 'application/pdf',
      sizeBytes: pdfBuffer.length,
      uploadedBy: expect.objectContaining({ id: erin.id }),
      createdAt: clock.now().toISOString(),
      downloadUrl: expect.stringContaining(TEST_PUBLIC_URL),
    });
    expect(storedFiles(TEST_ORG_ID, ticketId)).toHaveLength(1);

    const list = await request(app).get(`${BASE}/${ticketId}/attachments`).set(as(ada)).expect(200);
    const items = (list.body as { items: AttachmentBody[] }).items;
    expect(items.map((a) => a.fileName)).toEqual(['Invoice.pdf']);
    const download = await request(app)
      .get(items[0]!.downloadUrl.slice(TEST_PUBLIC_URL.length))
      .responseType('blob')
      .expect(200);
    expect(download.headers['content-type']).toBe('application/pdf');
    expect(download.headers['content-disposition']).toBe('attachment; filename=Invoice.pdf');

    const { rows } = await db
      .forOrg(TEST_ORG_ID)
      .query<{ type: string; to_value: string }>(
        `select type, to_value from ticket_events where type = 'attachment_added'`,
      );
    expect(rows).toEqual([{ type: 'attachment_added', to_value: 'Invoice.pdf' }]);
  });

  it('notifies the assignee when the requester uploads, and the requester when someone else does', async () => {
    await db
      .forOrg(TEST_ORG_ID)
      .query('update tickets set assignee_id = $2 where id = $1', [ticketId, bea.id]);
    await upload(ticketId, pdfBuffer, 'a.pdf').expect(201);
    await upload(ticketId, pngBuffer, 'b.png', ada).expect(201);
    const { rows } = await db
      .forOrg(TEST_ORG_ID)
      .query<{ user_id: string; title: string; created_at: Date }>(
        'select user_id, title, created_at from notifications order by created_at',
      );
    expect(new Set(rows.map((r) => r.title))).toEqual(new Set(['New attachment on HD-1001']));
    const byTime = new Map<number, string[]>();
    for (const r of rows) {
      const at = r.created_at.getTime();
      byTime.set(at, [...(byTime.get(at) ?? []), r.user_id]);
    }
    expect([...byTime.values()].map((ids) => ids.sort())).toEqual([
      [bea.id],
      [bea.id, erin.id].sort(),
    ]);
  });

  it('an HTML file named report.pdf answers 415 and stores nothing', async () => {
    const res = await upload(
      ticketId,
      Buffer.from('<html><script>x</script></html>'),
      'report.pdf',
    ).expect(415);
    expect(res.body).toMatchObject({ code: 'UNSUPPORTED_FILE_TYPE' });
    expect(storedFiles(TEST_ORG_ID, ticketId)).toEqual([]);
    expect(await attachmentCount()).toBe(0);
  });

  it('a file over 20 MB answers 413 FILE_TOO_LARGE', async () => {
    const big = Buffer.concat([pdfBuffer, Buffer.alloc(20 * MB)]);
    const res = await upload(ticketId, big, 'big.pdf').expect(413);
    expect(res.body).toMatchObject({ code: 'FILE_TOO_LARGE' });
    expect(storedFiles(TEST_ORG_ID, ticketId)).toEqual([]);
  });

  it('in a sandbox a 1.5 MB file answers 413', async () => {
    const sandbox = await insertSandboxOrganization(platform, {
      slug: 'demo-attach1',
      name: 'Demo',
      expiresAt: new Date(Date.parse(NOW) + 3_600_000),
      maxUsers: 100,
    });
    const demoUser = (await createUser(db, { orgId: sandbox.id, fullName: 'Demo' })).user;
    const id = await seedTicket(sandbox.id, demoUser);
    const file = Buffer.concat([pdfBuffer, Buffer.alloc(1.5 * MB)]);
    const res = await upload(id, file, 'big.pdf', demoUser).expect(413);
    expect(res.body).toMatchObject({ code: 'FILE_TOO_LARGE' });
    expect(storedFiles(sandbox.id, id)).toEqual([]);
    await upload(id, pdfBuffer, 'small.pdf', demoUser).expect(201);
  });

  it('the eleventh attachment answers 409 TICKET_ATTACHMENT_LIMIT', async () => {
    for (let i = 0; i < 10; i += 1)
      await upload(ticketId, pngBuffer, `p${String(i)}.png`).expect(201);
    const res = await upload(ticketId, pngBuffer, 'p10.png').expect(409);
    expect(res.body).toMatchObject({ code: 'TICKET_ATTACHMENT_LIMIT' });
    expect(storedFiles(TEST_ORG_ID, ticketId)).toHaveLength(10);
  });

  it('an upload past the workspace quota answers 413 STORAGE_QUOTA_EXCEEDED and leaves no file in storage', async () => {
    await platform.query('update organizations set storage_quota_bytes = $2 where id = $1', [
      TEST_ORG_ID,
      pdfBuffer.length + 10,
    ]);
    await upload(ticketId, pdfBuffer, 'a.pdf').expect(201);
    const res = await upload(ticketId, pdfBuffer, 'b.pdf').expect(413);
    expect(res.body).toMatchObject({ code: 'STORAGE_QUOTA_EXCEEDED' });
    expect(storedFiles(TEST_ORG_ID, ticketId)).toHaveLength(1);
    expect(await attachmentCount()).toBe(1);
  });

  it("a colleague's upload to someone else's ticket answers 404 and stores nothing", async () => {
    await upload(ticketId, pdfBuffer, 'a.pdf', colin).expect(404);
    await request(app).get(`${BASE}/${ticketId}/attachments`).set(as(colin)).expect(404);
    await upload('00000000-0000-4000-8000-000000000099', pdfBuffer, 'a.pdf').expect(404);
    expect(storedFiles(TEST_ORG_ID, ticketId)).toEqual([]);
    // No file at all: still 404 for a ticket the caller cannot see, 400 for one they can.
    await request(app).post(`${BASE}/${ticketId}/attachments`).set(as(colin)).expect(404);
    const missing = await request(app).post(`${BASE}/${ticketId}/attachments`).set(as(erin));
    expect(missing.status).toBe(400);
    expect(missing.body).toMatchObject({ errors: [expect.objectContaining({ path: 'file' })] });
  });

  it('a closed ticket refuses attachments with 409 TICKET_CLOSED', async () => {
    const closed = await seedTicket(TEST_ORG_ID, erin, 'closed');
    const res = await upload(closed, pdfBuffer, 'a.pdf').expect(409);
    expect(res.body).toMatchObject({ code: 'TICKET_CLOSED' });
    expect(storedFiles(TEST_ORG_ID, closed)).toEqual([]);
  });

  it('a file name with path parts is stored cleaned', async () => {
    const res = await upload(ticketId, pdfBuffer, '../../etc/report.pdf').expect(201);
    expect((res.body as AttachmentBody).fileName).toBe('report.pdf');
  });
});
