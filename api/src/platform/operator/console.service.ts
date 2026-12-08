import type { Env } from '../../config/env';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import type { OrgStatus } from '../../lib/organization-types';
import { offsetOf, type Page, type PageQuery } from '../../lib/pagination';
import { orgPrefix, type FileStorage } from '../../lib/storage';
import { countOpenAbuseReports } from '../abuse/abuse.repository';
import { countLiveSandboxes } from '../organizations.repository';
import { recordPlatformAudit } from '../platform-audit';
import type { PlatformDb } from '../platform-db';
import {
  countMail,
  countWorkspacesByStatus,
  findWorkspace,
  listAuditLog,
  listWorkspaces,
  resetInactivity,
  setWorkspaceStatus,
  type AuditEntry,
  type WorkspaceRecord,
  type WorkspaceSummary,
} from './console.repository';

export interface ConsoleActor {
  operatorId: string;
  ip: string | null;
}

const notFound = () => new AppError(404, 'NOT_FOUND', 'Workspace not found');

function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function createConsoleService(deps: {
  env: Pick<Env, 'SANDBOX_MAX_LIVE' | 'MAIL_DAILY_CAP_GLOBAL'>;
  platform: PlatformDb;
  storage: FileStorage;
  clock: Clock;
}) {
  const { env, platform, storage, clock } = deps;

  /** Moves a workspace from one status to another and records who did it, in one transaction. */
  async function transition(
    actor: ConsoleActor,
    id: string,
    change: { from: OrgStatus; to: OrgStatus; action: string; reason?: string },
  ): Promise<WorkspaceSummary> {
    return platform.withTransaction(async (tx) => {
      const workspace = await findWorkspace(tx, id, { lock: true });
      if (!workspace) throw notFound();
      if (workspace.status !== change.from) {
        throw new AppError(
          409,
          'WORKSPACE_STATE_CONFLICT',
          `Only a workspace that is ${change.from.replace('_', ' ')} can be changed this way; this one is ${workspace.status.replace('_', ' ')}`,
        );
      }
      await setWorkspaceStatus(tx, id, change.to);
      if (change.to === 'active') await resetInactivity(tx, id, clock.now());
      await recordPlatformAudit(tx, {
        operatorId: actor.operatorId,
        action: change.action,
        targetType: 'organization',
        targetId: id,
        details: {
          slug: workspace.slug,
          ...(change.reason !== undefined && { reason: change.reason }),
        },
        ip: actor.ip,
        at: clock.now(),
      });
      const { storageQuotaBytes: _quota, ...summary } = workspace;
      return change.to === 'active'
        ? { ...summary, status: change.to, inactivityWarnedAt: null, lastActiveAt: clock.now() }
        : { ...summary, status: change.to };
    });
  }

  return {
    async overview() {
      const now = clock.now();
      const [byStatus, live, mail, openReports] = await Promise.all([
        countWorkspacesByStatus(platform),
        countLiveSandboxes(platform, now),
        countMail(platform, startOfUtcDay(now)),
        countOpenAbuseReports(platform),
      ]);
      return {
        workspaces: {
          active: byStatus.get('active') ?? 0,
          pendingVerification: byStatus.get('pending_verification') ?? 0,
          suspended: byStatus.get('suspended') ?? 0,
          pendingDeletion: byStatus.get('pending_deletion') ?? 0,
        },
        sandboxes: { live, cap: env.SANDBOX_MAX_LIVE },
        mail: { ...mail, globalCap: env.MAIL_DAILY_CAP_GLOBAL },
        abuseReports: { open: openReports },
      };
    },

    async list(
      filter: { status?: OrgStatus; q?: string; includeSandboxes: boolean },
      page: PageQuery,
    ): Promise<Page<WorkspaceSummary>> {
      const { items, total } = await listWorkspaces(platform, {
        ...filter,
        limit: page.pageSize,
        offset: offsetOf(page),
      });
      return { items, page: page.page, pageSize: page.pageSize, total };
    },

    async get(id: string): Promise<WorkspaceRecord & { storageUsedBytes: number }> {
      const workspace = await findWorkspace(platform, id);
      if (!workspace) throw notFound();
      return { ...workspace, storageUsedBytes: await storage.usage(orgPrefix(id)) };
    },

    suspend: (actor: ConsoleActor, id: string, reason: string) =>
      transition(actor, id, {
        from: 'active',
        to: 'suspended',
        action: 'workspace.suspended',
        reason,
      }),

    reactivate: (actor: ConsoleActor, id: string) =>
      transition(actor, id, { from: 'suspended', to: 'active', action: 'workspace.reactivated' }),

    async auditLog(page: PageQuery): Promise<Page<AuditEntry>> {
      const { items, total } = await listAuditLog(platform, {
        limit: page.pageSize,
        offset: offsetOf(page),
      });
      return { items, page: page.page, pageSize: page.pageSize, total };
    },
  };
}
