import type { Queryable } from '../../db/db';
import { AppError } from '../../lib/errors';
import { SANDBOX_MAX_UPLOAD_BYTES } from '../../lib/sandbox';

/** How long a signed download link for an attachment or document lasts. */
export const DOWNLOAD_URL_TTL_SECONDS = 300;

/** A demo workspace takes only small files; a real one takes up to the upload middleware's limit. */
export async function checkUploadSize(q: Queryable, orgId: string, bytes: number): Promise<void> {
  if (bytes <= SANDBOX_MAX_UPLOAD_BYTES) return;
  const { rows } = await q.query<{ isSandbox: boolean }>(
    `select is_sandbox as "isSandbox" from organizations where id = $1`,
    [orgId],
  );
  if (rows[0]?.isSandbox) {
    throw new AppError(413, 'FILE_TOO_LARGE', 'In a demo workspace files must be 1 MB or smaller');
  }
}

/**
 * Bytes the workspace's ticket attachments and document versions take, read through row-level
 * security. Avatars and post covers are not counted: each is capped at 2 MB, one per person or post.
 */
export async function storageUsedBytes(q: Queryable): Promise<number> {
  const { rows } = await q.query<{ used: number }>(
    `select ((select coalesce(sum(size_bytes), 0) from ticket_attachments)
           + (select coalesce(sum(size_bytes), 0) from document_versions))::float8 as used`,
  );
  return rows[0]?.used ?? 0;
}

/**
 * Claims room for a new file inside the caller's transaction, which must then insert the file's
 * row. Uploads of one workspace queue on an advisory lock, so two at once cannot both pass.
 */
export async function reserveStorage(tx: Queryable, orgId: string, bytes: number): Promise<void> {
  await tx.query(`select pg_advisory_xact_lock(hashtextextended('storage:' || $1, 0))`, [orgId]);
  const { rows } = await tx.query<{ quota: number }>(
    `select storage_quota_bytes::float8 as quota from organizations where id = $1`,
    [orgId],
  );
  const quota = rows[0]?.quota ?? 0;
  const used = await storageUsedBytes(tx);
  if (used + bytes > quota) {
    const megabytes = Math.round(quota / (1024 * 1024));
    throw new AppError(
      413,
      'STORAGE_QUOTA_EXCEEDED',
      `This workspace has used its ${String(megabytes)} MB of storage`,
    );
  }
}
