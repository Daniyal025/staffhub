import type { Queryable } from '../../db/db';
import type { UserSummarySource } from '../users/user-presenter';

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

const SUBTREE_SQL = `with recursive tree as (
     select id from document_folders where id = $1
     union all
     select f.id from document_folders f join tree t on f.parent_id = t.id
   )`;

/**
 * Sets the department of a folder, every folder below it, and all their documents.
 *
 * Filing a document share-locks its folder and creating a subfolder locks its parent, so once every
 * folder in the tree is locked here nothing new can join it. Each statement under READ COMMITTED
 * sees what committed before it started, so the tree is locked again until it stops growing (a
 * subfolder created while waiting appears in the next pass), and the updates then run as fresh
 * statements that see every document and folder filed before the locks were taken.
 */
export async function setSubtreeDepartment(
  q: Queryable,
  id: string,
  departmentId: string | null,
): Promise<void> {
  let locked = '';
  for (;;) {
    const { rows } = await q.query<{ id: string }>(
      `${SUBTREE_SQL}
       select id from document_folders where id in (select id from tree) order by id for update`,
      [id],
    );
    const ids = rows.map((r) => r.id).join(',');
    if (ids === locked) break;
    locked = ids;
  }
  await q.query(
    `${SUBTREE_SQL}
     update document_folders set department_id = $2 where id in (select id from tree)`,
    [id, departmentId],
  );
  await q.query(
    `${SUBTREE_SQL}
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

/** Locks the folder against a department change while a document is filed in it. */
export async function shareLockFolder(
  q: Queryable,
  id: string,
): Promise<{ departmentId: string | null } | null> {
  const { rows } = await q.query<{ departmentId: string | null }>(
    `select department_id as "departmentId" from document_folders where id = $1 for share`,
    [id],
  );
  return rows[0] ?? null;
}

export interface VersionRow {
  id: string;
  documentId: string;
  versionNo: number;
  storageKey: string;
  fileName: string;
  mime: string;
  sizeBytes: number;
  uploadedBy: UserSummarySource | null;
  createdAt: Date;
}

interface VersionRecord {
  id: string;
  documentId: string;
  versionNo: number;
  storageKey: string;
  fileName: string;
  mime: string;
  sizeBytes: number;
  uploaderId: string | null;
  uploaderFullName: string | null;
  uploaderJobTitle: string | null;
  uploaderAvatarKey: string | null;
  createdAt: Date;
}

const VERSION_COLUMNS = `
  v.id, v.document_id as "documentId", v.version_no as "versionNo",
  v.storage_key as "storageKey", v.file_name as "fileName", v.mime,
  v.size_bytes::float8 as "sizeBytes", v.created_at as "createdAt",
  v.uploaded_by as "uploaderId", u.full_name as "uploaderFullName",
  u.job_title as "uploaderJobTitle", u.avatar_key as "uploaderAvatarKey"`;

const mapVersion = (r: VersionRecord): VersionRow => ({
  id: r.id,
  documentId: r.documentId,
  versionNo: r.versionNo,
  storageKey: r.storageKey,
  fileName: r.fileName,
  mime: r.mime,
  sizeBytes: r.sizeBytes,
  uploadedBy:
    r.uploaderId && r.uploaderFullName !== null
      ? {
          id: r.uploaderId,
          fullName: r.uploaderFullName,
          jobTitle: r.uploaderJobTitle ?? '',
          avatarKey: r.uploaderAvatarKey,
        }
      : null,
  createdAt: r.createdAt,
});

export interface DocumentRow {
  id: string;
  title: string;
  description: string;
  folder: { id: string; name: string } | null;
  department: { id: string; name: string } | null;
  current: VersionRow;
  updatedAt: Date;
}

interface DocumentRecord {
  id: string;
  title: string;
  description: string;
  folderId: string | null;
  folderName: string | null;
  departmentId: string | null;
  departmentName: string | null;
  updatedAt: Date;
  version: VersionRecord & { createdAt: string };
}

/** A document with its folder, department and current (highest-numbered) version. */
const DOCUMENT_SELECT = `
  select d.id, d.title, d.description, d.folder_id as "folderId", f.name as "folderName",
         d.department_id as "departmentId", dep.name as "departmentName",
         d.updated_at as "updatedAt",
         (select to_jsonb(x) from (
            select ${VERSION_COLUMNS}
              from document_versions v left join users u on u.id = v.uploaded_by
             where v.document_id = d.id order by v.version_no desc limit 1
          ) x) as version
    from documents d
    left join document_folders f on f.id = d.folder_id
    left join departments dep on dep.id = d.department_id`;

function mapDocument(r: DocumentRecord): DocumentRow {
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    folder: r.folderId && r.folderName !== null ? { id: r.folderId, name: r.folderName } : null,
    department:
      r.departmentId && r.departmentName !== null
        ? { id: r.departmentId, name: r.departmentName }
        : null,
    current: mapVersion({ ...r.version, createdAt: new Date(r.version.createdAt) }),
    updatedAt: r.updatedAt,
  };
}

/**
 * Documents the viewer may see. With a search, everything visible ranked by match (within the
 * folder when one is given); without one, the folder given, or the top level.
 */
export async function listDocuments(
  q: Queryable,
  viewer: { isAdmin: boolean; departmentId: string | null },
  filter: {
    folderId?: string;
    searching: boolean;
    tsQuery: string | null;
    page: number;
    pageSize: number;
  },
): Promise<{ rows: DocumentRow[]; total: number }> {
  const params: unknown[] = [
    viewer.isAdmin,
    viewer.departmentId,
    filter.folderId ?? null,
    filter.searching,
    filter.tsQuery,
  ];
  const where = `
    where ($1::boolean or ${documentScopeSql('d', '$2')})
      and (case when $3::uuid is not null then d.folder_id = $3
                when $4::boolean then true
                else d.folder_id is null end)
      and (not $4::boolean or ($5::text is not null and d.search @@ to_tsquery('simple', $5)))`;
  const order = filter.searching
    ? `ts_rank(d.search, to_tsquery('simple', $5)) desc, lower(d.title), d.id`
    : `lower(d.title), d.id`;
  const { rows } = await q.query<DocumentRecord>(
    `${DOCUMENT_SELECT} ${where} order by ${order} limit $6 offset $7`,
    [...params, filter.pageSize, (filter.page - 1) * filter.pageSize],
  );
  const count = await q.query<{ n: number }>(
    `select count(*)::int as n from documents d ${where}`,
    params,
  );
  return { rows: rows.map(mapDocument), total: count.rows[0]?.n ?? 0 };
}

export async function findDocument(q: Queryable, id: string): Promise<DocumentRow | null> {
  const { rows } = await q.query<DocumentRecord>(`${DOCUMENT_SELECT} where d.id = $1`, [id]);
  return rows[0] ? mapDocument(rows[0]) : null;
}

export interface LockedDocument {
  id: string;
  title: string;
  description: string;
  folderId: string | null;
}

export async function lockDocument(tx: Queryable, id: string): Promise<LockedDocument | null> {
  const { rows } = await tx.query<LockedDocument>(
    `select id, title, description, folder_id as "folderId" from documents where id = $1 for update`,
    [id],
  );
  return rows[0] ?? null;
}

/** Newest first. */
export async function listVersions(q: Queryable, documentId: string): Promise<VersionRow[]> {
  const { rows } = await q.query<VersionRecord>(
    `select ${VERSION_COLUMNS} from document_versions v
       left join users u on u.id = v.uploaded_by
      where v.document_id = $1 order by v.version_no desc`,
    [documentId],
  );
  return rows.map(mapVersion);
}

export async function findVersion(
  q: Queryable,
  documentId: string,
  versionId: string,
): Promise<VersionRow | null> {
  const { rows } = await q.query<VersionRecord>(
    `select ${VERSION_COLUMNS} from document_versions v
       left join users u on u.id = v.uploaded_by
      where v.document_id = $1 and v.id = $2`,
    [documentId, versionId],
  );
  return rows[0] ? mapVersion(rows[0]) : null;
}

export async function insertDocument(
  tx: Queryable,
  d: {
    id: string;
    folderId: string | null;
    departmentId: string | null;
    title: string;
    description: string;
    createdBy: string;
    at: Date;
  },
): Promise<void> {
  await tx.query(
    `insert into documents (id, folder_id, department_id, title, description, created_by,
                            created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $7)`,
    [d.id, d.folderId, d.departmentId, d.title, d.description, d.createdBy, d.at],
  );
}

export async function nextVersionNo(tx: Queryable, documentId: string): Promise<number> {
  const { rows } = await tx.query<{ n: number }>(
    `select coalesce(max(version_no), 0)::int + 1 as n from document_versions
      where document_id = $1`,
    [documentId],
  );
  return rows[0]?.n ?? 1;
}

export async function insertVersion(
  tx: Queryable,
  v: {
    documentId: string;
    versionNo: number;
    storageKey: string;
    fileName: string;
    mime: string;
    sizeBytes: number;
    uploadedBy: string;
    at: Date;
  },
): Promise<void> {
  await tx.query(
    `insert into document_versions
       (document_id, version_no, storage_key, file_name, mime, size_bytes, uploaded_by, created_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [v.documentId, v.versionNo, v.storageKey, v.fileName, v.mime, v.sizeBytes, v.uploadedBy, v.at],
  );
}

export async function updateDocument(
  tx: Queryable,
  id: string,
  d: { title: string; description: string; folderId: string | null; departmentId: string | null },
): Promise<void> {
  await tx.query(
    `update documents set title = $2, description = $3, folder_id = $4, department_id = $5
      where id = $1`,
    [id, d.title, d.description, d.folderId, d.departmentId],
  );
}

/** Marks the document changed (a new version); the trigger stamps updated_at. */
export async function touchDocument(tx: Queryable, id: string): Promise<void> {
  await tx.query(`update documents set title = title where id = $1`, [id]);
}

/** Deletes the document and its versions; returns the versions' storage keys. */
export async function deleteDocument(tx: Queryable, id: string): Promise<string[]> {
  const { rows } = await tx.query<{ key: string }>(
    `select storage_key as key from document_versions where document_id = $1`,
    [id],
  );
  await tx.query(`delete from documents where id = $1`, [id]);
  return rows.map((r) => r.key);
}
