import { isReservedWorkspaceName } from '../../lib/reserved-workspace-names';
import { workspaceSlug } from '../../modules/workspaces/workspaces.schemas';
import type { PlatformDb } from '../platform-db';

export type AvailabilityReason = 'invalid' | 'reserved' | 'taken';

export interface WorkspaceAvailability {
  workspace: string;
  available: boolean;
  reason: AvailabilityReason | null;
}

/**
 * Judges a typed workspace name: invalid, then reserved, then taken (any organisation row counts,
 * whatever its status). Never throws for a bad name; it answers with a reason instead.
 */
export async function checkWorkspaceAvailability(
  platform: PlatformDb,
  input: unknown,
): Promise<WorkspaceAvailability> {
  const typed = typeof input === 'string' ? input.trim() : '';
  const parsed = workspaceSlug.safeParse(input);
  if (!parsed.success) return { workspace: typed, available: false, reason: 'invalid' };
  const workspace = parsed.data;
  if (isReservedWorkspaceName(workspace))
    return { workspace, available: false, reason: 'reserved' };
  const { rows } = await platform.query('select 1 from organizations where slug = $1 limit 1', [
    workspace,
  ]);
  if (rows.length > 0) return { workspace, available: false, reason: 'taken' };
  return { workspace, available: true, reason: null };
}
