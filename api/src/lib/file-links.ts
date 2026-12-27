import { createHmac, timingSafeEqual } from 'node:crypto';
import { assertValidStorageKey, type FileStorage } from './storage';

const HOUR_SECONDS = 3600;

/** Makes a time-limited link to a stored file, served by the API's /files route. */
export type FileLinkSigner = FileStorage['signedUrl'];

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

/** Signs `/files/...` links under publicBaseUrl. The same for every store, so links never change. */
export function createFileLinkSigner(opts: {
  secret: string;
  publicBaseUrl: string;
}): FileLinkSigner {
  const base = opts.publicBaseUrl.replace(/\/+$/, '');
  return (key, { ttlSeconds, now, downloadName }) => {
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
  };
}
