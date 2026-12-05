import type { Db, Queryable } from '../../db/db';
import type { Clock } from '../../lib/clock';
import { AppError } from '../../lib/errors';
import type { Page, PageQuery } from '../../lib/pagination';
import { toPrefixTsQuery } from '../../lib/search';
import type { FileStorage } from '../../lib/storage';
import { presentUserSummary, type UserSummary } from '../users/user-presenter';
import * as repo from './directory.repository';

export interface DirectoryEntry extends UserSummary {
  email: string;
  departmentId: string | null;
  departmentName: string | null;
  phone: string | null;
  extension: string | null;
  location: string | null;
}

export interface DirectoryProfile extends DirectoryEntry {
  hiredOn: string | null;
  manager: UserSummary | null;
  directReports: UserSummary[];
}

interface Deps {
  db: Db;
  clock: Clock;
  storage: FileStorage;
}

export function createDirectoryService({ db, clock, storage }: Deps) {
  const presenterDeps = { storage, clock };

  const toEntry = (row: repo.DirectoryRow): DirectoryEntry => ({
    ...presentUserSummary(presenterDeps, row),
    email: row.email,
    departmentId: row.departmentId,
    departmentName: row.departmentName,
    phone: row.phone,
    extension: row.extension,
    location: row.location,
  });

  return {
    async search(
      orgId: string,
      filter: { q?: string | undefined; departmentId?: string | undefined },
      page: PageQuery,
    ): Promise<Page<DirectoryEntry>> {
      const { rows, total } = await repo.searchDirectory(
        db.forOrg(orgId),
        { tsQuery: toPrefixTsQuery(filter.q ?? ''), departmentId: filter.departmentId },
        page,
      );
      return { items: rows.map(toEntry), page: page.page, pageSize: page.pageSize, total };
    },

    /** An active person's profile. Pass a transaction to read inside it. */
    async getProfile(
      orgId: string,
      id: string,
      q: Queryable = db.forOrg(orgId),
    ): Promise<DirectoryProfile> {
      const row = await repo.findActiveProfile(q, id);
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Person not found');
      const reports = await repo.listActiveReports(q, id);
      return {
        ...toEntry(row),
        hiredOn: row.hiredOn,
        manager: row.manager ? presentUserSummary(presenterDeps, row.manager) : null,
        directReports: reports.map((r) => presentUserSummary(presenterDeps, r)),
      };
    },
  };
}

export type DirectoryService = ReturnType<typeof createDirectoryService>;
