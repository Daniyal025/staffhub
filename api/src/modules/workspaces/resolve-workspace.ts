import type { Db, WorkspaceRef } from '../../db/db';
import { AppError } from '../../lib/errors';
import type { OrgStatus } from '../../lib/organization-types';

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

/**
 * Why a signed-in session may not continue in a workspace with this status, or null if it may.
 * A suspended workspace says so (it may come back); any other closed state reads as a disabled account.
 */
export function sessionWorkspaceError(status: OrgStatus): AppError | null {
  if (status === 'active') return null;
  if (status === 'suspended') {
    return new AppError(403, 'WORKSPACE_SUSPENDED', 'This workspace is suspended');
  }
  return new AppError(401, 'ACCOUNT_DISABLED', 'This account has been deactivated');
}
