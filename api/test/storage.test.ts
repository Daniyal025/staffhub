import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createFileLinkSigner, verifyFileSignature } from '../src/lib/file-links';
import { orgPrefix } from '../src/lib/storage';
import { createTestStorage, TEST_STORAGE_DIR } from './helpers/storage';
import { describeFileStorage } from './helpers/storage-contract';

const storage = createTestStorage();
const opts = { ttlSeconds: 86_400, now: new Date('2026-12-02T09:05:00Z') };
const SECRET = 'z'.repeat(40);

describeFileStorage('local storage', () => Promise.resolve(createTestStorage()));

describe('local storage', () => {
  it('signed URLs are stable within an hour and change after it', () => {
    const a = storage.signedUrl('avatars/u/x.png', {
      ttlSeconds: 86_400,
      now: new Date('2026-12-02T09:05:00Z'),
    });
    const b = storage.signedUrl('avatars/u/x.png', {
      ttlSeconds: 86_400,
      now: new Date('2026-12-02T09:55:00Z'),
    });
    const c = storage.signedUrl('avatars/u/x.png', {
      ttlSeconds: 86_400,
      now: new Date('2026-12-02T10:01:00Z'),
    });
    expect(a).toBe(b);
    expect(c).not.toBe(a);
    expect(a).toMatch(
      /^http:\/\/localhost:4000\/files\/avatars\/u\/x\.png\?exp=\d+&sig=[0-9a-f]{64}$/,
    );
  });

  it('rounds exp up to the next whole hour, then adds the ttl', () => {
    const url = new URL(storage.signedUrl('a/b.png', opts));
    // 09:05 rounds up to 10:00, plus 24h.
    expect(Number(url.searchParams.get('exp'))).toBe(Date.parse('2026-12-03T10:00:00Z') / 1000);
  });

  it.each(['../secret', '/etc/passwd', 'Avatars/X.png', 'a/../../b', '', 'a/..', 'a\\b'])(
    'rejects unsafe key %s',
    (key) => {
      expect(() => storage.signedUrl(key, opts)).toThrow(expect.objectContaining({ status: 400 }));
    },
  );

  it('rejects unsafe keys on put and delete', async () => {
    await expect(storage.put('../x', Buffer.from('a'), 'image/png')).rejects.toMatchObject({
      status: 400,
    });
    await expect(storage.delete('../x')).rejects.toMatchObject({ status: 400 });
  });

  it('puts and deletes files; deleting a missing file is not an error', async () => {
    await storage.put('avatars/u/file.png', Buffer.from('hello'), 'image/png');
    expect((await readFile(join(TEST_STORAGE_DIR, 'avatars/u/file.png'))).toString()).toBe('hello');
    await storage.delete('avatars/u/file.png');
    await expect(storage.delete('avatars/u/file.png')).resolves.toBeUndefined();
    await expect(readFile(join(TEST_STORAGE_DIR, 'avatars/u/file.png'))).rejects.toThrow();
  });
});

describe('workspace prefixes', () => {
  const orgA = '11111111-1111-4111-8111-111111111111';
  const orgB = '22222222-2222-4222-8222-222222222222';

  it('orgPrefix is orgs/<orgId>/', () => {
    expect(orgPrefix(orgA)).toBe(`orgs/${orgA}/`);
  });

  it("deletePrefix removes every file under one workspace and leaves another workspace's files", async () => {
    await storage.put(`orgs/${orgA}/avatars/u/a.png`, Buffer.from('a'), 'image/png');
    await storage.put(`orgs/${orgA}/logo/l.png`, Buffer.from('b'), 'image/png');
    await storage.put(`orgs/${orgB}/avatars/u/c.png`, Buffer.from('c'), 'image/png');
    await storage.deletePrefix(orgPrefix(orgA));
    expect(await storage.usage(orgPrefix(orgA))).toBe(0);
    await expect(readFile(join(TEST_STORAGE_DIR, `orgs/${orgA}/logo/l.png`))).rejects.toThrow();
    expect(
      (await readFile(join(TEST_STORAGE_DIR, `orgs/${orgB}/avatars/u/c.png`))).toString(),
    ).toBe('c');
    await storage.deletePrefix(orgPrefix(orgB));
  });

  it('deletePrefix on an empty prefix is a no-op', async () => {
    await expect(storage.deletePrefix(orgPrefix(orgA))).resolves.toBeUndefined();
  });

  it('usage sums file sizes under the prefix', async () => {
    await storage.put(`orgs/${orgA}/a.png`, Buffer.alloc(10), 'image/png');
    await storage.put(`orgs/${orgA}/x/b.png`, Buffer.alloc(20), 'image/png');
    await storage.put(`orgs/${orgA}/x/y/c.png`, Buffer.alloc(30), 'image/png');
    expect(await storage.usage(orgPrefix(orgA))).toBe(60);
    await storage.deletePrefix(orgPrefix(orgA));
  });

  it.each(['', 'orgs/', 'orgs/../', `orgs/${orgA}`, `orgs/${orgA}/x/`, 'avatars/'])(
    'deletePrefix and usage refuse %p',
    async (prefix) => {
      await expect(storage.deletePrefix(prefix)).rejects.toThrow();
      await expect(storage.usage(prefix)).rejects.toThrow();
    },
  );
});

describe('verifyFileSignature', () => {
  const signedUrl = createFileLinkSigner({ secret: SECRET, publicBaseUrl: 'http://x' });
  const now = new Date('2026-12-02T09:05:00Z');
  const url = new URL(signedUrl('a/b.png', { ttlSeconds: 60, now }));
  const exp = Number(url.searchParams.get('exp'));
  const sig = url.searchParams.get('sig') ?? '';

  it('accepts a valid signature before expiry', () => {
    expect(verifyFileSignature('a/b.png', exp, sig, { secret: SECRET, now })).toBe(true);
  });

  it('rejects expired, wrong key, wrong secret and malformed signatures', () => {
    const later = new Date((exp + 1) * 1000);
    expect(verifyFileSignature('a/b.png', exp, sig, { secret: SECRET, now: later })).toBe(false);
    expect(verifyFileSignature('a/c.png', exp, sig, { secret: SECRET, now })).toBe(false);
    expect(verifyFileSignature('a/b.png', exp, sig, { secret: 'q'.repeat(40), now })).toBe(false);
    expect(verifyFileSignature('a/b.png', exp, 'zz', { secret: SECRET, now })).toBe(false);
    expect(verifyFileSignature('a/b.png', exp + 1, sig, { secret: SECRET, now })).toBe(false);
  });
});
