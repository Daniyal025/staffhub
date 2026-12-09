import type { Clock } from '../../lib/clock';
import type { Role } from '../../lib/tokens';
import { isOverdue, ticketReference, type Priority } from '../../lib/sla';
import type { FileStorage } from '../../lib/storage';
import { DOWNLOAD_URL_TTL_SECONDS } from '../files/storage-quota';
import { presentUserSummary, type UserSummary } from '../users/user-presenter';
import type {
  TicketAttachmentRow,
  TicketCategoryRow,
  TicketCommentRow,
  TicketEventRow,
  TicketEventType,
  TicketRow,
  TicketStatus,
} from './helpdesk.repository';

export interface TicketCategoryView {
  id: string;
  name: string;
  position: number;
  isActive: boolean;
  createdAt: string;
}

export interface TicketCategoryRef {
  id: string;
  name: string;
}

export function presentCategory(row: TicketCategoryRow): TicketCategoryView {
  return {
    id: row.id,
    name: row.name,
    position: row.position,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
  };
}

export function presentCategoryRef(row: { id: string; name: string }): TicketCategoryRef {
  return { id: row.id, name: row.name };
}

export interface HelpdeskViewer {
  orgId: string;
  userId: string;
  role: Role;
}

export const isAdminRole = (role: HelpdeskViewer['role']): boolean =>
  role === 'admin' || role === 'owner';

/** The requester, or any admin. */
export function canSeeTicket(viewer: HelpdeskViewer, row: { requesterId: string }): boolean {
  return row.requesterId === viewer.userId || isAdminRole(viewer.role);
}

export interface TicketListItem {
  id: string;
  reference: string;
  subject: string;
  category: TicketCategoryRef;
  priority: Priority;
  status: TicketStatus;
  requester: UserSummary;
  assignee: UserSummary | null;
  dueAt: string;
  isOverdue: boolean;
  resolvedAt: string | null;
  satisfaction: number | null;
  ratedAt: string | null;
  createdAt: string;
  updatedAt: string;
  canComment: boolean;
  canReopen: boolean;
  canClose: boolean;
  canRate: boolean;
  canManage: boolean;
}

export interface TicketView extends TicketListItem {
  description: string;
}

interface PresenterDeps {
  storage: FileStorage;
  clock: Clock;
}

export function presentTicketListItem(
  deps: PresenterDeps,
  row: TicketRow,
  viewer: HelpdeskViewer,
): TicketListItem {
  const isRequester = row.requesterId === viewer.userId;
  const resolved = row.status === 'resolved';
  return {
    id: row.id,
    reference: ticketReference(row.number),
    subject: row.subject,
    category: presentCategoryRef(row.category),
    priority: row.priority,
    status: row.status,
    requester: presentUserSummary(deps, row.requester),
    assignee: row.assignee ? presentUserSummary(deps, row.assignee) : null,
    dueAt: row.dueAt.toISOString(),
    isOverdue: isOverdue(row, deps.clock.now()),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    satisfaction: row.satisfaction,
    ratedAt: row.ratedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    canComment: row.status !== 'closed',
    canReopen: isRequester && resolved,
    canClose: isRequester && resolved,
    canRate: isRequester && (resolved || row.status === 'closed') && row.satisfaction === null,
    canManage: isAdminRole(viewer.role),
  };
}

export function presentTicket(
  deps: PresenterDeps,
  row: TicketRow,
  viewer: HelpdeskViewer,
): TicketView {
  return { ...presentTicketListItem(deps, row, viewer), description: row.description };
}

export interface TicketComment {
  id: string;
  author: UserSummary | null;
  body: string;
  isInternal: boolean;
  createdAt: string;
}

export interface TicketEvent {
  id: string;
  type: TicketEventType;
  actor: UserSummary | null;
  from: string | null;
  to: string | null;
  createdAt: string;
}

export function presentComment(deps: PresenterDeps, row: TicketCommentRow): TicketComment {
  return {
    id: row.id,
    author: row.author ? presentUserSummary(deps, row.author) : null,
    body: row.body,
    isInternal: row.isInternal,
    createdAt: row.createdAt.toISOString(),
  };
}

export function presentEvent(deps: PresenterDeps, row: TicketEventRow): TicketEvent {
  return {
    id: row.id,
    type: row.type,
    actor: row.actor ? presentUserSummary(deps, row.actor) : null,
    from: row.from,
    to: row.to,
    createdAt: row.createdAt.toISOString(),
  };
}

export interface TicketAttachment {
  id: string;
  fileName: string;
  mime: string;
  sizeBytes: number;
  uploadedBy: UserSummary | null;
  createdAt: string;
  /** A signed link that downloads the file under its name; valid for 5 minutes. */
  downloadUrl: string;
}

export function presentAttachment(deps: PresenterDeps, row: TicketAttachmentRow): TicketAttachment {
  return {
    id: row.id,
    fileName: row.fileName,
    mime: row.mime,
    sizeBytes: row.sizeBytes,
    uploadedBy: row.uploadedBy ? presentUserSummary(deps, row.uploadedBy) : null,
    createdAt: row.createdAt.toISOString(),
    downloadUrl: deps.storage.signedUrl(row.storageKey, {
      ttlSeconds: DOWNLOAD_URL_TTL_SECONDS,
      now: deps.clock.now(),
      downloadName: row.fileName,
    }),
  };
}
