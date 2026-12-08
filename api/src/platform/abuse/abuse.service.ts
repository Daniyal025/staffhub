import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import { offsetOf, type Page, type PageQuery } from '../../lib/pagination';
import { recordPlatformAudit } from '../platform-audit';
import type { PlatformDb } from '../platform-db';
import {
  closeAbuseReport,
  findAbuseReportForUpdate,
  insertAbuseReport,
  listAbuseReports,
  type AbuseReport,
} from './abuse.repository';
import type { AbuseReportBody, AbuseStatus, ResolveAbuseReportBody } from './abuse.schemas';

/** A blank optional field is stored as null. */
const orNull = (value: string | undefined): string | null =>
  value === undefined || value === '' ? null : value;

export function createAbuseService(deps: { platform: PlatformDb; clock: Clock }) {
  const { platform, clock } = deps;

  return {
    /** Stores the report whether or not the workspace exists, so the answer reveals nothing. */
    async submit(input: Omit<AbuseReportBody, 'turnstileToken'>): Promise<void> {
      await insertAbuseReport(platform, {
        workspaceSlug: orNull(input.workspace),
        reporterEmail: input.reporterEmail ?? null,
        category: input.category,
        details: input.details,
        at: clock.now(),
      });
    },

    async list(status: AbuseStatus | undefined, page: PageQuery): Promise<Page<AbuseReport>> {
      const { items, total } = await listAbuseReports(platform, {
        ...(status && { status }),
        limit: page.pageSize,
        offset: offsetOf(page),
      });
      return { items, page: page.page, pageSize: page.pageSize, total };
    },

    async resolve(
      actor: { operatorId: string; ip: string | null },
      id: string,
      input: ResolveAbuseReportBody,
    ): Promise<AbuseReport> {
      return platform.withTransaction(async (tx) => {
        const report = await findAbuseReportForUpdate(tx, id);
        if (!report) throw new AppError(404, 'NOT_FOUND', 'Abuse report not found');
        if (report.status !== 'open') {
          throw new AppError(409, 'WORKSPACE_STATE_CONFLICT', 'This report is already closed');
        }
        const at = clock.now();
        const closed = await closeAbuseReport(tx, id, {
          status: input.status,
          note: orNull(input.note),
          operatorId: actor.operatorId,
          at,
        });
        await recordPlatformAudit(tx, {
          operatorId: actor.operatorId,
          action: 'abuse_report.resolved',
          targetType: 'abuse_report',
          targetId: id,
          details: { status: input.status },
          ip: actor.ip,
          at,
        });
        return closed;
      });
    },
  };
}
