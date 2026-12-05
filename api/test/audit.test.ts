import { diffFields, recordAudit } from '../src/lib/audit';
import { createUser } from './helpers/factories';
import { getOwnerTestDb, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';

const db = getTestDb();
const owner = getOwnerTestDb();

beforeEach(async () => {
  await truncateAll();
});

describe('diffFields', () => {
  it('keeps only changed fields and returns null for no change', () => {
    expect(diffFields({ a: 1, b: 2 }, { a: 1, b: 3 }, ['a', 'b'])).toEqual({
      before: { b: 2 },
      after: { b: 3 },
    });
    expect(diffFields({ a: 1 }, { a: 1 }, ['a'])).toBeNull();
  });
});

describe('recordAudit', () => {
  it('writes one row with the given time', async () => {
    const { user } = await createUser(db);
    const at = new Date('2026-12-02T10:00:00.000Z');
    await recordAudit(db.forOrg(TEST_ORG_ID), {
      actorId: user.id,
      action: 'user.update',
      entityType: 'user',
      entityId: user.id,
      changes: { before: { a: 1 }, after: { a: 2 } },
      ip: '203.0.113.5',
      at,
    });
    const { rows } = await owner.query<{
      action: string;
      at: Date;
      changes: unknown;
      ip: string;
    }>('select action, at, changes, host(ip) as ip from audit_log');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.action).toBe('user.update');
    expect(rows[0]?.at.toISOString()).toBe(at.toISOString());
    expect(rows[0]?.changes).toEqual({ before: { a: 1 }, after: { a: 2 } });
    expect(rows[0]?.ip).toBe('203.0.113.5');
  });

  it('defaults changes to an empty object and allows null actor, entity and ip', async () => {
    await recordAudit(db.forOrg(TEST_ORG_ID), {
      actorId: null,
      action: 'x',
      entityType: 'user',
      entityId: null,
      at: new Date(),
    });
    const { rows } = await owner.query<{ changes: unknown }>('select changes from audit_log');
    expect(rows[0]?.changes).toEqual({});
  });
});
