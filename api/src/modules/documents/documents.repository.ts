import type { Queryable } from '../../db/db';

/**
 * The visibility rule for folders and documents: workspace-wide (no department) or the viewer's
 * own department. Admins skip it.
 */
export function documentScopeSql(alias: string, departmentParam: string): string {
  return `(${alias}.department_id is null or ${alias}.department_id = ${departmentParam}::uuid)`;
}

export interface FolderRow {
  id: string;
  name: string;
  parentId: string | null;
  department: { id: string; name: string } | null;
  documentCount: number;
  createdAt: Date;
}

interface FolderRecord {
  id: string;
  name: string;
  parentId: string | null;
  departmentId: string | null;
  departmentName: string | null;
  documentCount: number;
  createdAt: Date;
}

const mapFolder = (r: FolderRecord): FolderRow => ({
  id: r.id,
  name: r.name,
  parentId: r.parentId,
  department:
    r.departmentId && r.departmentName !== null
      ? { id: r.departmentId, name: r.departmentName }
      : null,
  documentCount: r.documentCount,
  createdAt: r.createdAt,
});

/** Folders the viewer may see, by name; each counts the documents the viewer may see in it. */
export async function listFolders(
  q: Queryable,
  viewer: { isAdmin: boolean; departmentId: string | null },
  id?: string,
): Promise<FolderRow[]> {
  const { rows } = await q.query<FolderRecord>(
    `select f.id, f.name, f.parent_id as "parentId", f.department_id as "departmentId",
            dep.name as "departmentName", f.created_at as "createdAt",
            (select count(*)::int from documents d
              where d.folder_id = f.id and ($1::boolean or ${documentScopeSql('d', '$2')}))
              as "documentCount"
       from document_folders f
       left join departments dep on dep.id = f.department_id
      where ($1::boolean or ${documentScopeSql('f', '$2')})
        and ($3::uuid is null or f.id = $3)
      order by lower(f.name), f.id`,
    [viewer.isAdmin, viewer.departmentId, id ?? null],
  );
  return rows.map(mapFolder);
}

export async function findFolder(q: Queryable, id: string): Promise<FolderRow | null> {
  const [row] = await listFolders(q, { isAdmin: true, departmentId: null }, id);
  return row ?? null;
}

/** Locks the folder and returns its parent and department; null when there is none. */
export async function lockFolder(
  q: Queryable,
  id: string,
): Promise<{
  id: string;
  name: string;
  parentId: string | null;
  departmentId: string | null;
} | null> {
  const { rows } = await q.query<{
    id: string;
    name: string;
    parentId: string | null;
    departmentId: string | null;
  }>(
    `select id, name, parent_id as "parentId", department_id as "departmentId"
       from document_folders where id = $1 for update`,
    [id],
  );
  return rows[0] ?? null;
}

export async function insertFolder(
  q: Queryable,
  f: { name: string; parentId: string | null; departmentId: string | null; at: Date },
): Promise<string> {
  const { rows } = await q.query<{ id: string }>(
    `insert into document_folders (name, parent_id, department_id, created_at, updated_at)
     values ($1, $2, $3, $4, $4) returning id`,
    [f.name, f.parentId, f.departmentId, f.at],
  );
  const row = rows[0];
  if (!row) throw new Error('insertFolder returned no row');
  return row.id;
}

export async function renameFolder(q: Queryable, id: string, name: string): Promise<void> {
  await q.query(`update document_folders set name = $2 where id = $1`, [id, name]);
}

/** Sets the department of a folder, every folder below it, and all their documents. */
export async function setSubtreeDepartment(
  q: Queryable,
  id: string,
  departmentId: string | null,
): Promise<void> {
  await q.query(
    `with recursive tree as (
       select id from document_folders where id = $1
       union all
       select f.id from document_folders f join tree t on f.parent_id = t.id
     ),
     folders as (
       update document_folders set department_id = $2 where id in (select id from tree)
     )
     update documents set department_id = $2 where folder_id in (select id from tree)`,
    [id, departmentId],
  );
}

export async function folderIsEmpty(q: Queryable, id: string): Promise<boolean> {
  const { rows } = await q.query(
    `select 1 from document_folders where parent_id = $1
     union all
     select 1 from documents where folder_id = $1
     limit 1`,
    [id],
  );
  return rows.length === 0;
}

export async function deleteFolder(q: Queryable, id: string): Promise<void> {
  await q.query(`delete from document_folders where id = $1`, [id]);
}

export async function departmentExists(q: Queryable, id: string): Promise<boolean> {
  const { rows } = await q.query(`select 1 from departments where id = $1`, [id]);
  return rows.length > 0;
}
