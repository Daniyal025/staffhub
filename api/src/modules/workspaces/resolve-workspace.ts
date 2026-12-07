import type { Db, WorkspaceRef } from '../../db/db';
import { AppError } from '../../lib/errors';
import type { OrgStatus } from '../../lib/organization-types';
import { isExpiredSandbox } from '../../lib/sandbox';
import { findOrganization } from '../organization/organization.repository';

const notFound = (): AppError => new AppError(404, 'WORKSPACE_NOT_FOUND', 'Workspace not found');

/**
 * The workspace for a slug, if people may sign in to it at now. A workspace that is missing, not
 * yet verified, being deleted or an expired sandbox answers 404, so the error never tells those
 * cases apart.
 */
export async function resolveActiveWorkspace(
  db: Db,
  slug: string,
  now: Date,
): Promise<WorkspaceRef> {
  const ref = await db.resolveWorkspace(slug);
  if (!ref || ref.status === 'pending_verification' || ref.status === 'pending_deletion') {
    throw notFound();
  }
  // No clean-up job may have run yet, so an expired sandbox can still be here.
  const org = await findOrganization(db.forOrg(ref.orgId), ref.orgId);
  if (!org || isExpiredSandbox(org, now)) throw notFound();
  if (ref.status === 'suspended') {
    throw new AppError(403, 'WORKSPACE_SUSPENDED', 'This workspace is suspended');
  }
  return ref;
}

/** The state of a signed-in user's organisation, as findActor reads it. */
export interface SessionWorkspace {
  orgStatus: OrgStatus;
  orgIsSandbox: boolean;
  orgExpiresAt: Date | null;
}

/**
 * Why a signed-in session may not continue in this workspace at now, or null if it may. An expired
 * sandbox says so; a suspended workspace says so (it may come back); any other closed state reads
 * as a disabled account.
 */
export function sessionWorkspaceError(org: SessionWorkspace, now: Date): AppError | null {
  if (isExpiredSandbox({ isSandbox: org.orgIsSandbox, expiresAt: org.orgExpiresAt }, now)) {
    return new AppError(403, 'WORKSPACE_EXPIRED', 'This demo workspace has expired');
  }
  if (org.orgStatus === 'active') return null;
  if (org.orgStatus === 'suspended') {
    return new AppError(403, 'WORKSPACE_SUSPENDED', 'This workspace is suspended');
  }
  return new AppError(401, 'ACCOUNT_DISABLED', 'This account has been deactivated');
}
