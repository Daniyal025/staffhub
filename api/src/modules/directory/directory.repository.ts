import type { Queryable } from '../../db/db';
import { offsetOf, type PageQuery } from '../../lib/pagination';
import type { UserSummarySource } from '../users/user-presenter';

export interface DirectoryRow extends UserSummarySource {
  email: string;
  departmentId: string | null;
  departmentName: string | null;
  phone: string | null;
  extension: string | null;
  location: string | null;
}

export interface ProfileRow extends DirectoryRow {
  hiredOn: string | null;
  manager: UserSummarySource | null;
}

interface DirectoryRecord {
  id: string;
  full_name: string;
  job_title: string;
  avatar_key: string | null;
  email: string;
  department_id: string | null;
  department_name: string | null;
  phone: string | null;
  extension: string | null;
  location: string | null;
}

interface ProfileRecord extends DirectoryRecord {
  hired_on: string | null;
  manager_id: string | null;
  manager_full_name: string | null;
  manager_job_title: string | null;
  manager_avatar_key: string | null;
}

const SELECT = `u.id, u.full_name, u.job_title, u.avatar_key, u.email, u.department_id,
  d.name as department_name, u.phone, u.extension, u.location`;
const FROM = `from users u left join departments d on d.id = u.department_id`;

const mapEntry = (r: DirectoryRecord): DirectoryRow => ({
  id: r.id,
  fullName: r.full_name,
  jobTitle: r.job_title,
  avatarKey: r.avatar_key,
  email: r.email,
  departmentId: r.department_id,
  departmentName: r.department_name,
  phone: r.phone,
  extension: r.extension,
  location: r.location,
});

export interface DirectoryFilter {
  /** A prefix tsquery from toPrefixTsQuery, or null for no text search. */
  tsQuery: string | null;
  departmentId: string | undefined;
}

/** Active users, optionally narrowed by a text query (user or department) and a department. */
export async function searchDirectory(
  q: Queryable,
  filter: DirectoryFilter,
  page: PageQuery,
): Promise<{ rows: DirectoryRow[]; total: number }> {
  const match = `($2::text is null
    or u.search @@ to_tsquery('simple', $2) or d.search @@ to_tsquery('simple', $2))`;
  const where = `where u.is_active and ($1::uuid is null or u.department_id = $1) and ${match}`;
  const params = [filter.departmentId ?? null, filter.tsQuery];

  const [list, count] = await Promise.all([
    q.query<DirectoryRecord>(
      `select ${SELECT} ${FROM} ${where}
       order by case when $2::text is null then 0
                     else ts_rank(u.search, to_tsquery('simple', $2)) end desc,
                u.full_name, u.id
       limit $3 offset $4`,
      [...params, page.pageSize, offsetOf(page)],
    ),
    q.query<{ total: string }>(`select count(*) as total ${FROM} ${where}`, params),
  ]);
  return { rows: list.rows.map(mapEntry), total: Number(count.rows[0]?.total ?? 0) };
}

/** One active user with their manager (if active), or null when missing or inactive. */
export async function findActiveProfile(q: Queryable, id: string): Promise<ProfileRow | null> {
  const { rows } = await q.query<ProfileRecord>(
    `select ${SELECT}, u.hired_on,
            m.id as manager_id, m.full_name as manager_full_name,
            m.job_title as manager_job_title, m.avatar_key as manager_avatar_key
     ${FROM}
     left join users m on m.id = u.manager_id and m.is_active
     where u.id = $1 and u.is_active`,
    [id],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    ...mapEntry(r),
    hiredOn: r.hired_on,
    manager: r.manager_id
      ? {
          id: r.manager_id,
          fullName: r.manager_full_name ?? '',
          jobTitle: r.manager_job_title ?? '',
          avatarKey: r.manager_avatar_key,
        }
      : null,
  };
}

export async function listActiveReports(q: Queryable, id: string): Promise<UserSummarySource[]> {
  const { rows } = await q.query<{
    id: string;
    full_name: string;
    job_title: string;
    avatar_key: string | null;
  }>(
    `select id, full_name, job_title, avatar_key from users
     where manager_id = $1 and is_active order by full_name, id`,
    [id],
  );
  return rows.map((r) => ({
    id: r.id,
    fullName: r.full_name,
    jobTitle: r.job_title,
    avatarKey: r.avatar_key,
  }));
}
