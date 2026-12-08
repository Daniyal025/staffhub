import { createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { assertValidOrgPrefix, assertValidStorageKey, type FileStorage } from './storage';

const HOUR_SECONDS = 3600;

function sign(secret: string, key: string, exp: number, name?: string): string {
  return createHmac('sha256', secret)
    .update(`${key}:${String(exp)}${name ? `:${name}` : ''}`)
    .digest('hex');
}

/** True when the signature matches the key and expiry, and the link has not expired. */
export function verifyFileSignature(
  key: string,
  exp: number,
  sig: string,
  opts: { secret: string; now: Date; name?: string },
): boolean {
  if (!Number.isFinite(exp) || exp * 1000 <= opts.now.getTime()) return false;
  if (!/^[0-9a-f]{64}$/.test(sig)) return false;
  const expected = sign(opts.secret, key, exp, opts.name);
  return timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex'));
}

/** Stores files on local disk under `dir`, served through signed `/files/...` URLs. */
export function createLocalStorage(opts: {
  dir: string;
  secret: string;
  publicBaseUrl: string;
}): FileStorage {
  const base = opts.publicBaseUrl.replace(/\/+$/, '');
  const pathOf = (key: string): string => {
    assertValidStorageKey(key);
    return join(opts.dir, key);
  };
  const folderOf = (prefix: string): string => {
    assertValidOrgPrefix(prefix);
    return join(opts.dir, prefix);
  };

  return {
    async put(key, body) {
      const file = pathOf(key);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, body);
    },

    async delete(key) {
      await rm(pathOf(key), { force: true });
    },

    async deletePrefix(prefix) {
      await rm(folderOf(prefix), { recursive: true, force: true });
    },

    async usage(prefix) {
      const folder = folderOf(prefix);
      let entries;
      try {
        entries = await readdir(folder, { recursive: true, withFileTypes: true });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return 0;
        throw err;
      }
      let total = 0;
      for (const entry of entries) {
        if (entry.isFile()) total += (await stat(join(entry.parentPath, entry.name))).size;
      }
      return total;
    },

    signedUrl(key, { ttlSeconds, now, downloadName }) {
      assertValidStorageKey(key);
      // Round up to the next whole hour so the URL is identical for the rest of the hour.
      const nowSeconds = Math.floor(now.getTime() / 1000);
      const exp = Math.ceil(nowSeconds / HOUR_SECONDS) * HOUR_SECONDS + ttlSeconds;
      const query = new URLSearchParams({
        exp: String(exp),
        sig: sign(opts.secret, key, exp, downloadName),
      });
      if (downloadName) query.set('name', downloadName);
      return `${base}/files/${key}?${query.toString()}`;
    },
  };
}
