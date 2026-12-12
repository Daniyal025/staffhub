import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import type { Page, PageQuery } from '../../lib/pagination';
import type { FileStorage } from '../../lib/storage';
import { presentUserSummary, type UserSummary } from '../users/user-presenter';
import { listAudit, type AuditFilters } from './audit.repository';

export interface AuditLogEntry {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actor: UserSummary | null;
  changes: Record<string, unknown>;
  ip: string | null;
  at: string;
}

export interface AuditLogService {
  list(orgId: string, filters: AuditFilters, page: PageQuery): Promise<Page<AuditLogEntry>>;
}

/** Reads an organisation's audit log for its admins. Writing stays with recordAudit. */
export function createAuditLogService(deps: {
  db: Db;
  clock: Clock;
  storage: FileStorage;
}): AuditLogService {
  return {
    async list(orgId, filters, page) {
      const { rows, total } = await listAudit(deps.db.forOrg(orgId), filters, page);
      return {
        items: rows.map((row) => ({
          id: row.id,
          action: row.action,
          entityType: row.entityType,
          entityId: row.entityId,
          actor: row.actorId
            ? presentUserSummary(deps, {
                id: row.actorId,
                fullName: row.actorName ?? '',
                jobTitle: row.actorJobTitle ?? '',
                avatarKey: row.actorAvatarKey,
              })
            : null,
          changes: row.changes,
          ip: row.ip,
          at: row.at.toISOString(),
        })),
        page: page.page,
        pageSize: page.pageSize,
        total,
      };
    },
  };
}
