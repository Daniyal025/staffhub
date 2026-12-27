import { mkdir, open, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createFileLinkSigner } from './file-links';
import { assertValidOrgPrefix, assertValidStorageKey, type FileStorage } from './storage';

/** True for the errors that mean "there is no such file". */
function isMissing(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException).code;
  return code === 'ENOENT' || code === 'ENOTDIR' || code === 'EISDIR';
}

/** Stores files on local disk under `dir`, read through signed `/files/...` URLs. */
export function createLocalStorage(opts: {
  dir: string;
  secret: string;
  publicBaseUrl: string;
}): FileStorage {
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

    async open(key) {
      const file = pathOf(key);
      let handle;
      try {
        handle = await open(file, 'r');
      } catch (err) {
        if (isMissing(err)) return null;
        throw err;
      }
      const info = await handle.stat();
      if (!info.isFile()) {
        await handle.close();
        return null;
      }
      return { body: handle.createReadStream(), size: info.size };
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
        if (isMissing(err)) return 0;
        throw err;
      }
      let total = 0;
      for (const entry of entries) {
        if (entry.isFile()) total += (await stat(join(entry.parentPath, entry.name))).size;
      }
      return total;
    },

    signedUrl: createFileLinkSigner(opts),
  };
}
