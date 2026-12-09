import type { Clock } from '../../lib/clock';
import type { FileStorage } from '../../lib/storage';
import type { Role } from '../../lib/tokens';
import { presentUserSummary, type UserSummary } from '../users/user-presenter';
import type { DocumentRow, FolderRow, VersionRow } from './documents.repository';

export interface DocumentViewer {
  orgId: string;
  userId: string;
  role: Role;
  departmentId: string | null;
}

export const isDocumentAdmin = (viewer: { role: Role }): boolean =>
  viewer.role === 'admin' || viewer.role === 'owner';

/** Workspace-wide, the viewer's own department, or any for admins. */
export function documentVisible(
  viewer: DocumentViewer,
  row: { department: { id: string } | null },
): boolean {
  return isDocumentAdmin(viewer) || !row.department || row.department.id === viewer.departmentId;
}

export const scopeOf = (viewer: DocumentViewer) => ({
  isAdmin: isDocumentAdmin(viewer),
  departmentId: viewer.departmentId,
});

export interface FolderView {
  id: string;
  name: string;
  parentId: string | null;
  department: { id: string; name: string } | null;
  documentCount: number;
  createdAt: string;
}

export function presentFolder(row: FolderRow): FolderView {
  return {
    id: row.id,
    name: row.name,
    parentId: row.parentId,
    department: row.department,
    documentCount: row.documentCount,
    createdAt: row.createdAt.toISOString(),
  };
}

interface PresenterDeps {
  storage: FileStorage;
  clock: Clock;
}

export interface DocumentVersionView {
  id: string;
  versionNo: number;
  fileName: string;
  mime: string;
  sizeBytes: number;
  uploadedBy: UserSummary | null;
  createdAt: string;
}

export interface DocumentListItem {
  id: string;
  title: string;
  description: string;
  folder: { id: string; name: string } | null;
  department: { id: string; name: string } | null;
  current: DocumentVersionView;
  updatedAt: string;
}

export interface DocumentView extends DocumentListItem {
  versions: DocumentVersionView[];
}

export function presentVersion(deps: PresenterDeps, row: VersionRow): DocumentVersionView {
  return {
    id: row.id,
    versionNo: row.versionNo,
    fileName: row.fileName,
    mime: row.mime,
    sizeBytes: row.sizeBytes,
    uploadedBy: row.uploadedBy ? presentUserSummary(deps, row.uploadedBy) : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function presentDocumentListItem(deps: PresenterDeps, row: DocumentRow): DocumentListItem {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    folder: row.folder,
    department: row.department,
    current: presentVersion(deps, row.current),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function presentDocument(
  deps: PresenterDeps,
  row: DocumentRow,
  versions: VersionRow[],
): DocumentView {
  return {
    ...presentDocumentListItem(deps, row),
    versions: versions.map((v) => presentVersion(deps, v)),
  };
}
