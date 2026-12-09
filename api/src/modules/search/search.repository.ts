import type { Queryable } from '../../db/db';
import { documentScopeSql } from '../documents/documents.repository';
import { postVisibleSql } from '../posts/posts.repository';
import type { UserSummarySource } from '../users/user-presenter';

export interface PersonHit extends UserSummarySource {
  department: { id: string; name: string } | null;
}

/** Active people whose name, title, location or email name match, best match first. */
export async function searchPeople(
  q: Queryable,
  tsQuery: string,
  limit: number,
): Promise<PersonHit[]> {
  const { rows } = await q.query<
    UserSummarySource & { departmentId: string | null; departmentName: string | null }
  >(
    `select u.id, u.full_name as "fullName", u.job_title as "jobTitle",
            u.avatar_key as "avatarKey", d.id as "departmentId", d.name as "departmentName"
       from users u left join departments d on d.id = u.department_id
      where u.is_active and u.search @@ to_tsquery('simple', $1)
      order by ts_rank(u.search, to_tsquery('simple', $1)) desc, lower(u.full_name), u.id
      limit $2`,
    [tsQuery, limit],
  );
  return rows.map(({ departmentId, departmentName, ...user }) => ({
    ...user,
    department:
      departmentId && departmentName !== null ? { id: departmentId, name: departmentName } : null,
  }));
}

export interface PostHit {
  id: string;
  kind: string;
  title: string;
  summary: string;
  publishedAt: Date;
}

/** Posts the viewer may see now, best match first. */
export async function searchPosts(
  q: Queryable,
  viewer: { departmentId: string | null },
  tsQuery: string,
  now: Date,
  limit: number,
): Promise<PostHit[]> {
  const { rows } = await q.query<PostHit>(
    `select p.id, p.kind, p.title, p.summary, p.published_at as "publishedAt"
       from posts p
      where ${postVisibleSql('p', '$2', '$3')} and p.search @@ to_tsquery('simple', $1)
      order by ts_rank(p.search, to_tsquery('simple', $1)) desc, p.published_at desc, p.id
      limit $4`,
    [tsQuery, now, viewer.departmentId, limit],
  );
  return rows;
}

export interface DocumentHit {
  id: string;
  title: string;
  folder: { id: string; name: string } | null;
  updatedAt: Date;
}

/** Documents the viewer may see (admins: all), best match first. */
export async function searchDocuments(
  q: Queryable,
  viewer: { isAdmin: boolean; departmentId: string | null },
  tsQuery: string,
  limit: number,
): Promise<DocumentHit[]> {
  const { rows } = await q.query<{
    id: string;
    title: string;
    folderId: string | null;
    folderName: string | null;
    updatedAt: Date;
  }>(
    `select d.id, d.title, f.id as "folderId", f.name as "folderName", d.updated_at as "updatedAt"
       from documents d left join document_folders f on f.id = d.folder_id
      where ($2::boolean or ${documentScopeSql('d', '$3')})
        and d.search @@ to_tsquery('simple', $1)
      order by ts_rank(d.search, to_tsquery('simple', $1)) desc, lower(d.title), d.id
      limit $4`,
    [tsQuery, viewer.isAdmin, viewer.departmentId, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    folder: r.folderId && r.folderName !== null ? { id: r.folderId, name: r.folderName } : null,
    updatedAt: r.updatedAt,
  }));
}
