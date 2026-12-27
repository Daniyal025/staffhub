import { buffer } from 'node:stream/consumers';
import { orgPrefix, type FileStorage } from '../../src/lib/storage';

const orgA = '11111111-1111-4111-8111-111111111111';
const orgB = '22222222-2222-4222-8222-222222222222';

/** What every FileStorage must do, whichever store is behind it. */
export function describeFileStorage(name: string, make: () => Promise<FileStorage>): void {
  describe(`${name}: the storage contract`, () => {
    let storage: FileStorage;

    async function read(key: string): Promise<string | null> {
      const file = await storage.open(key);
      return file ? (await buffer(file.body)).toString() : null;
    }

    beforeAll(async () => {
      storage = await make();
    });

    afterEach(async () => {
      await storage.deletePrefix(orgPrefix(orgA));
      await storage.deletePrefix(orgPrefix(orgB));
    });

    it('open returns the exact bytes and size that were put', async () => {
      const body = Buffer.from(Array.from({ length: 70_000 }, (_, i) => i % 256));
      await storage.put(`orgs/${orgA}/documents/d/v.pdf`, body, 'application/pdf');
      const file = await storage.open(`orgs/${orgA}/documents/d/v.pdf`);
      expect(file?.size).toBe(body.length);
      expect(Buffer.compare(await buffer(file!.body), body)).toBe(0);
    });

    it('open returns null for a missing key, and for a folder', async () => {
      await storage.put(`orgs/${orgA}/x/a.png`, Buffer.from('a'), 'image/png');
      expect(await storage.open(`orgs/${orgA}/x/missing.png`)).toBeNull();
      expect(await storage.open(`orgs/${orgA}/x`)).toBeNull();
    });

    it('put twice on one key keeps the second body', async () => {
      const key = `orgs/${orgA}/logo/l.png`;
      await storage.put(key, Buffer.from('first'), 'image/png');
      await storage.put(key, Buffer.from('second'), 'image/png');
      expect(await read(key)).toBe('second');
    });

    it('delete removes the file, and a missing file is not an error', async () => {
      const key = `orgs/${orgA}/logo/l.png`;
      await storage.put(key, Buffer.from('a'), 'image/png');
      await storage.delete(key);
      expect(await storage.open(key)).toBeNull();
      await expect(storage.delete(key)).resolves.toBeUndefined();
    });

    it("usage sums only the workspace's own files, at any depth", async () => {
      expect(await storage.usage(orgPrefix(orgA))).toBe(0);
      await storage.put(`orgs/${orgA}/a.png`, Buffer.alloc(10), 'image/png');
      await storage.put(`orgs/${orgA}/x/y/c.png`, Buffer.alloc(30), 'image/png');
      await storage.put(`orgs/${orgB}/b.png`, Buffer.alloc(500), 'image/png');
      expect(await storage.usage(orgPrefix(orgA))).toBe(40);
    });

    it("deletePrefix removes one workspace's files and leaves another's", async () => {
      await storage.put(`orgs/${orgA}/avatars/u/a.png`, Buffer.from('a'), 'image/png');
      await storage.put(`orgs/${orgA}/logo/l.png`, Buffer.from('b'), 'image/png');
      await storage.put(`orgs/${orgB}/avatars/u/c.png`, Buffer.from('c'), 'image/png');
      await storage.deletePrefix(orgPrefix(orgA));
      expect(await read(`orgs/${orgA}/logo/l.png`)).toBeNull();
      expect(await read(`orgs/${orgB}/avatars/u/c.png`)).toBe('c');
      await expect(storage.deletePrefix(orgPrefix(orgA))).resolves.toBeUndefined();
    });

    it('unsafe keys are refused by every method', async () => {
      const refused = { status: 400, code: 'BAD_REQUEST' };
      await expect(storage.open('../x')).rejects.toMatchObject(refused);
      await expect(storage.put('A/x', Buffer.from('a'), 'image/png')).rejects.toMatchObject(
        refused,
      );
      await expect(storage.delete('/etc/passwd')).rejects.toMatchObject(refused);
    });

    it.each(['', 'orgs/', 'orgs/../', `orgs/${orgA}`, 'avatars/'])(
      'bulk calls refuse the prefix %p',
      async (prefix) => {
        await expect(storage.deletePrefix(prefix)).rejects.toThrow('Invalid workspace prefix');
        await expect(storage.usage(prefix)).rejects.toThrow('Invalid workspace prefix');
      },
    );
  });
}
