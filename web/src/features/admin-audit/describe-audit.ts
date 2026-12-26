import type { components } from '@/api/schema';
import { productName } from '@/lib/product';

type UserSummary = components['schemas']['UserSummary'];
/** The generator types a nullable person as an intersection; this is what the API sends. */
export type AuditLogEntry = Omit<components['schemas']['AuditLogEntry'], 'actor'> & {
  actor: UserSummary | null;
};

const NAME_KEYS = ['fullName', 'title', 'name', 'label', 'reference', 'fileName'] as const;

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

/** The name of what the entry is about, when the API recorded one. */
function nameIn(changes: Record<string, unknown>): string | null {
  for (const source of [asRecord(changes.after), asRecord(changes.before), changes]) {
    if (!source) continue;
    for (const key of NAME_KEYS) {
      const value = source[key];
      if (typeof value === 'string' && value.trim()) return value;
      const nested = asRecord(value);
      if (nested && typeof nested.after === 'string' && nested.after.trim()) return nested.after;
    }
  }
  return null;
}

type Phrase = (name: string | null) => string;
/** "the department "Nursing"", or "a department" when the entry carries no name. */
const thing =
  (noun: string, article = 'a'): Phrase =>
  (name) =>
    name ? `the ${noun} "${name}"` : `${article} ${noun}`;
const person: Phrase = (name) => name ?? 'a person';
const post: Phrase = (name) => (name ? `"${name}"` : 'a post');

const SENTENCES: Record<string, (name: string | null) => string> = {
  'user.created': (n) => `invited ${person(n)}`,
  'user.updated': (n) => `changed ${person(n)}`,
  'user.deactivated': (n) => `deactivated ${person(n)}`,
  'user.reactivated': (n) => `reactivated ${person(n)}`,
  'user.deleted': (n) => (n ? `deleted the account of ${n}` : 'deleted an account'),
  'user.exported': () => 'exported the list of people',
  'user.password_reset_sent': (n) => `sent a reset link to ${person(n)}`,
  'user.profile_updated': () => 'updated their profile',
  'user.avatar_updated': () => 'changed their photo',
  'user.avatar_removed': () => 'removed their photo',
  'department.created': (n) => `added ${thing('department')(n)}`,
  'department.updated': (n) => `changed ${thing('department')(n)}`,
  'department.deleted': (n) => `deleted ${thing('department')(n)}`,
  'department_link.created': (n) => `added ${thing('quick link')(n)}`,
  'department_link.updated': (n) => `changed ${thing('quick link')(n)}`,
  'department_link.deleted': (n) => `removed ${thing('quick link')(n)}`,
  'post.created': (n) => `drafted ${post(n)}`,
  'post.updated': (n) => `edited ${post(n)}`,
  'post.deleted': (n) => `deleted ${post(n)}`,
  'post.published': (n) => `published ${post(n)}`,
  'post.unpublished': (n) => `unpublished ${post(n)}`,
  'post.archived': (n) => `archived ${post(n)}`,
  'post.cover_updated': (n) => `changed the cover of ${post(n)}`,
  'post.cover_removed': (n) => `removed the cover of ${post(n)}`,
  'document.created': (n) => `uploaded ${thing('document')(n)}`,
  'document.updated': (n) => `changed ${thing('document')(n)}`,
  'document.deleted': (n) => `deleted ${thing('document')(n)}`,
  'document.version_added': (n) => `uploaded a new version of ${thing('document')(n)}`,
  'document_folder.created': (n) => `created ${thing('folder')(n)}`,
  'document_folder.updated': (n) => `changed ${thing('folder')(n)}`,
  'document_folder.deleted': (n) => `deleted ${thing('folder')(n)}`,
  'leave_type.created': (n) => `added ${thing('leave type')(n)}`,
  'leave_type.updated': (n) => `changed ${thing('leave type')(n)}`,
  'leave_type.deleted': (n) => `deleted ${thing('leave type')(n)}`,
  'leave_request.approved': () => 'approved a leave request',
  'leave_request.rejected': () => 'declined a leave request',
  'leave_request.exported': () => 'exported leave requests',
  'leave_entitlement.set': () => 'set a leave entitlement',
  'leave_entitlement.removed': () => 'returned a leave entitlement to the default',
  'public_holiday.created': (n) => `added ${thing('public holiday')(n)}`,
  'public_holiday.updated': (n) => `changed ${thing('public holiday')(n)}`,
  'public_holiday.deleted': (n) => `deleted ${thing('public holiday')(n)}`,
  'ticket.updated': (n) => (n ? `updated the ticket ${n}` : 'updated a ticket'),
  'ticket_category.created': (n) => `added ${thing('helpdesk category')(n)}`,
  'ticket_category.updated': (n) => `changed ${thing('helpdesk category')(n)}`,
  'ticket_category.deleted': (n) => `deleted ${thing('helpdesk category')(n)}`,
  'organization.created': () => 'created the workspace',
  'organization.verified': () => 'verified the workspace',
  'organization.logo_changed': () => 'changed the workspace logo',
  'organization.logo_removed': () => 'removed the workspace logo',
  'organization.ownership_transferred': (n) =>
    n ? `transferred ownership to ${n}` : 'transferred ownership of the workspace',
  'organization.deletion_requested': () => 'asked to delete the workspace',
  'organization.deletion_cancelled': () => 'cancelled deleting the workspace',
  'operator.login': () => 'signed in to the operator console',
  'operator.login_failed': () => 'failed to sign in to the operator console',
  'workspace.suspended': () => 'suspended a workspace',
  'workspace.reactivated': () => 'reactivated a workspace',
  'workspace.purged': () => 'deleted a workspace for good',
  'abuse_report.resolved': () => 'resolved an abuse report',
};

/** One audit entry as a sentence: "Alex Morgan invited Sam Rivera." */
export function describeAudit(entry: AuditLogEntry): string {
  const actor = entry.actor?.fullName ?? productName;
  const sentence = SENTENCES[entry.action];
  if (!sentence) return `${actor} ${entry.action} ${entry.entityType}`;
  return `${actor} ${sentence(nameIn(entry.changes))}.`;
}

export interface ChangedField {
  field: string;
  before: unknown;
  after: unknown;
}

/** "jobTitle" → "Job title", "departmentId" → "Department ID". */
export function fieldLabel(key: string): string {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\bid\b/g, 'ID');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * The fields an entry recorded, whatever shape the writer used: { before: {...}, after: {...} },
 * { field: { before, after } }, or plain details { field: value } (shown as after).
 */
export function changedFields(changes: Record<string, unknown>): ChangedField[] {
  const before = asRecord(changes.before);
  const after = asRecord(changes.after);
  if (before || after) {
    const keys = [...new Set([...Object.keys(after ?? {}), ...Object.keys(before ?? {})])];
    return keys.map((field) => ({ field, before: before?.[field], after: after?.[field] }));
  }
  return Object.entries(changes).map(([field, value]) => {
    const pair = asRecord(value);
    return pair && ('before' in pair || 'after' in pair)
      ? { field, before: pair.before, after: pair.after }
      : { field, before: undefined, after: value };
  });
}

/** A recorded value as plain text; React escapes it, so markup shows literally. */
export function showValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'Empty';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  return JSON.stringify(value);
}
