import type { Role } from '../../lib/tokens';
import type { FolderRow } from './documents.repository';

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
