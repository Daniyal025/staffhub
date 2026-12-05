import type { Db, WorkspaceRef } from '../../db/db';
import { AppError } from '../../lib/errors';

/**
 * The workspace for a slug, if people may sign in to it. A workspace that is missing, not yet
 * verified or being deleted answers 404, so the error never tells those cases apart.
 */
export async function resolveActiveWorkspace(db: Db, slug: string): Promise<WorkspaceRef> {
  const ref = await db.resolveWorkspace(slug);
  if (!ref || ref.status === 'pending_verification' || ref.status === 'pending_deletion') {
    throw new AppError(404, 'WORKSPACE_NOT_FOUND', 'Workspace not found');
  }
  if (ref.status === 'suspended') {
    throw new AppError(403, 'WORKSPACE_SUSPENDED', 'This workspace is suspended');
  }
  return ref;
}
