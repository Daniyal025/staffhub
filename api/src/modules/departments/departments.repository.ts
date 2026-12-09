import type { Queryable } from '../../db/db';
import type { UserSummarySource } from '../users/user-presenter';

/** A departments row as stored, in camelCase. */
export interface DepartmentRow {
  id: string;
  name: string;
  slug: string;
  description: string;
  headUserId: string | null;
}

export interface DepartmentListRow extends Omit<DepartmentRow, 'headUserId'> {
  memberCount: number;
  head: UserSummarySource | null;
}

export interface LinkRow {
  id: string;
  departmentId: string;
  label: string;
  url: string;
  position: number;
}

interface DepartmentRecord {
  id: string;
  name: string;
  slug: string;
  description: string;
  head_user_id: string | null;
}

interface ListRecord {
  id: string;
  name: string;
  slug: string;
  description: string;
  member_count: number;
  head_id: string | null;
  head_full_name: string | null;
  head_job_title: string | null;
  head_avatar_key: string | null;
}

interface LinkRecord {
  id: string;
  department_id: string;
  label: string;
  url: string;
  position: number;
}

const DEPARTMENT_COLUMNS = 'id, name, slug, description, head_user_id';
const LINK_COLUMNS = 'id, department_id, label, url, position';

const mapDepartment = (r: DepartmentRecord): DepartmentRow => ({
  id: r.id,
  name: r.name,
  slug: r.slug,
  description: r.description,
  headUserId: r.head_user_id,
});

const mapLink = (r: LinkRecord): LinkRow => ({
  id: r.id,
  departmentId: r.department_id,
  label: r.label,
  url: r.url,
  position: r.position,
});

function mapListRow(r: ListRecord): DepartmentListRow {
  return {
    id: r.id,
    name: r.name,
    slug: r.slug,
    description: r.description,
    memberCount: r.member_count,
    head:
      r.head_id === null
        ? null
        : {
            id: r.head_id,
            fullName: r.head_full_name ?? '',
            jobTitle: r.head_job_title ?? '',
            avatarKey: r.head_avatar_key,
          },
  };
}

/** Departments with active member counts and head, by name. Optionally narrowed to one. */
export async function listDepartments(
  q: Queryable,
  filter: { id?: string; slug?: string } = {},
): Promise<DepartmentListRow[]> {
  const { rows } = await q.query<ListRecord>(
    `select d.id, d.name, d.slug, d.description,
            (count(m.id) filter (where m.is_active))::int as member_count,
            h.id as head_id, h.full_name as head_full_name,
            h.job_title as head_job_title, h.avatar_key as head_avatar_key
       from departments d
       left join users m on m.department_id = d.id
       left join lateral (
         select u.id, u.full_name, u.job_title, u.avatar_key
           from users u where u.id = d.head_user_id and u.is_active
       ) h on true
      where ($1::uuid is null or d.id = $1) and ($2::text is null or d.slug = $2)
      group by d.id, h.id, h.full_name, h.job_title, h.avatar_key
      order by d.name, d.id`,
    [filter.id ?? null, filter.slug ?? null],
  );
  return rows.map(mapListRow);
}

/** Active members of a department, sorted by name. */
export async function listActiveMembers(
  q: Queryable,
  departmentId: string,
): Promise<UserSummarySource[]> {
  const { rows } = await q.query<{
    id: string;
    full_name: string;
    job_title: string;
    avatar_key: string | null;
  }>(
    `select id, full_name, job_title, avatar_key from users
      where department_id = $1 and is_active
      order by full_name, id`,
    [departmentId],
  );
  return rows.map((r) => ({
    id: r.id,
    fullName: r.full_name,
    jobTitle: r.job_title,
    avatarKey: r.avatar_key,
  }));
}

/** Locks the department row for the rest of the transaction and returns it. */
export async function lockDepartment(q: Queryable, id: string): Promise<DepartmentRow | null> {
  const { rows } = await q.query<DepartmentRecord>(
    `select ${DEPARTMENT_COLUMNS} from departments where id = $1 for update`,
    [id],
  );
  return rows[0] ? mapDepartment(rows[0]) : null;
}

export async function insertDepartment(
  q: Queryable,
  input: { name: string; slug: string; description: string; headUserId: string | null },
): Promise<DepartmentRow> {
  const { rows } = await q.query<DepartmentRecord>(
    `insert into departments (name, slug, description, head_user_id)
     values ($1, $2, $3, $4) returning ${DEPARTMENT_COLUMNS}`,
    [input.name, input.slug, input.description, input.headUserId],
  );
  const row = rows[0];
  if (!row) throw new Error('insertDepartment returned no row');
  return mapDepartment(row);
}

export async function updateDepartment(
  q: Queryable,
  id: string,
  input: { name: string; description: string; headUserId: string | null },
): Promise<void> {
  await q.query(
    `update departments set name = $2, description = $3, head_user_id = $4 where id = $1`,
    [id, input.name, input.description, input.headUserId],
  );
}

export async function deleteDepartment(q: Queryable, id: string): Promise<void> {
  await q.query(`delete from departments where id = $1`, [id]);
}

/** True when any user, active or not, belongs to the department. */
export async function departmentHasMembers(q: Queryable, id: string): Promise<boolean> {
  const { rows } = await q.query(`select 1 from users where department_id = $1 limit 1`, [id]);
  return rows.length > 0;
}

/** True when any post, in any status, is meant for the department. */
export async function departmentHasPosts(q: Queryable, id: string): Promise<boolean> {
  const { rows } = await q.query(`select 1 from posts where department_id = $1 limit 1`, [id]);
  return rows.length > 0;
}

/** Folders (and so documents) scoped to the department. */
export async function departmentHasDocuments(q: Queryable, id: string): Promise<boolean> {
  const { rows } = await q.query(
    `select 1 from document_folders where department_id = $1
     union all
     select 1 from documents where department_id = $1
     limit 1`,
    [id],
  );
  return rows.length > 0;
}

export async function isActiveUser(q: Queryable, id: string): Promise<boolean> {
  const { rows } = await q.query(`select 1 from users where id = $1 and is_active`, [id]);
  return rows.length > 0;
}

export async function listLinks(q: Queryable, departmentId: string): Promise<LinkRow[]> {
  const { rows } = await q.query<LinkRecord>(
    `select ${LINK_COLUMNS} from department_links
      where department_id = $1 order by position, label, id`,
    [departmentId],
  );
  return rows.map(mapLink);
}

export async function findLink(
  q: Queryable,
  departmentId: string,
  linkId: string,
): Promise<LinkRow | null> {
  const { rows } = await q.query<LinkRecord>(
    `select ${LINK_COLUMNS} from department_links where id = $1 and department_id = $2 for update`,
    [linkId, departmentId],
  );
  return rows[0] ? mapLink(rows[0]) : null;
}

/** Inserts a link; without a position it goes after the department's last link. */
export async function insertLink(
  q: Queryable,
  input: { departmentId: string; label: string; url: string; position?: number },
): Promise<LinkRow> {
  const { rows } = await q.query<LinkRecord>(
    `insert into department_links (department_id, label, url, position)
     values ($1, $2, $3, coalesce($4::int,
       (select max(position) + 1 from department_links where department_id = $1), 0))
     returning ${LINK_COLUMNS}`,
    [input.departmentId, input.label, input.url, input.position ?? null],
  );
  const row = rows[0];
  if (!row) throw new Error('insertLink returned no row');
  return mapLink(row);
}

export async function updateLink(
  q: Queryable,
  id: string,
  input: { label: string; url: string; position: number },
): Promise<LinkRow> {
  const { rows } = await q.query<LinkRecord>(
    `update department_links set label = $2, url = $3, position = $4
      where id = $1 returning ${LINK_COLUMNS}`,
    [id, input.label, input.url, input.position],
  );
  const row = rows[0];
  if (!row) throw new Error('updateLink returned no row');
  return mapLink(row);
}

export async function deleteLink(q: Queryable, id: string): Promise<void> {
  await q.query(`delete from department_links where id = $1`, [id]);
}
