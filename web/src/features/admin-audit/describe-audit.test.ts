import { describeAudit, type AuditLogEntry } from './describe-audit';

/**
 * Every action the API writes, from `grep -rhoE "action: '[a-z_.]+'" api/src | sort -u`.
 * Two writers build the string from a template, so their results are listed in full here:
 * posts write `post.${action}` (published, unpublished, archived) and leave decisions write
 * `leave_request.${status}` (approved, rejected).
 */
const API_ACTIONS = [
  'abuse_report.resolved',
  'department.created',
  'department.deleted',
  'department.updated',
  'department_link.created',
  'department_link.deleted',
  'department_link.updated',
  'document.created',
  'document.deleted',
  'document.updated',
  'document.version_added',
  'document_folder.created',
  'document_folder.deleted',
  'document_folder.updated',
  'leave_entitlement.removed',
  'leave_entitlement.set',
  'leave_request.approved',
  'leave_request.rejected',
  'leave_request.exported',
  'leave_type.created',
  'leave_type.deleted',
  'leave_type.updated',
  'operator.login',
  'operator.login_failed',
  'organization.created',
  'organization.deletion_cancelled',
  'organization.deletion_requested',
  'organization.logo_changed',
  'organization.logo_removed',
  'organization.ownership_transferred',
  'organization.verified',
  'post.archived',
  'post.cover_removed',
  'post.cover_updated',
  'post.created',
  'post.deleted',
  'post.published',
  'post.unpublished',
  'post.updated',
  'public_holiday.created',
  'public_holiday.deleted',
  'public_holiday.updated',
  'ticket.updated',
  'ticket_category.created',
  'ticket_category.deleted',
  'ticket_category.updated',
  'user.avatar_removed',
  'user.avatar_updated',
  'user.created',
  'user.deactivated',
  'user.deleted',
  'user.exported',
  'user.password_reset_sent',
  'user.profile_updated',
  'user.reactivated',
  'user.updated',
  'workspace.purged',
  'workspace.reactivated',
  'workspace.suspended',
];

const alex = { id: 'u1', fullName: 'Alex Morgan', jobTitle: 'Administrator', avatarUrl: null };
const entry = (
  action: string,
  changes: Record<string, unknown> = {},
  actor: typeof alex | null = alex,
): AuditLogEntry => ({
  id: 'a1',
  action,
  entityType: action.split('.')[0]!,
  entityId: null,
  actor,
  changes,
  ip: null,
  at: '2026-12-09T07:00:00.000Z',
});

describe('describeAudit', () => {
  it('describeAudit covers every action string the API writes (the list is read from the API source in the test)', () => {
    // The fallback repeats the raw action string; a covered action reads as a sentence.
    const uncovered = API_ACTIONS.filter((action) => {
      const sentence = describeAudit(entry(action));
      return sentence.includes(action) || !/^Alex Morgan .+\.$/.test(sentence);
    });
    expect(uncovered).toEqual([]);
  });

  it('names what changed when the entry carries it', () => {
    expect(
      describeAudit(entry('user.created', { after: { fullName: 'Sam Rivera', email: 's@x.org' } })),
    ).toBe('Alex Morgan invited Sam Rivera.');
    expect(describeAudit(entry('post.published', { after: { title: 'Fire drill' } }))).toBe(
      'Alex Morgan published "Fire drill".',
    );
    expect(describeAudit(entry('document.deleted', { title: 'Leave policy' }))).toBe(
      'Alex Morgan deleted the document "Leave policy".',
    );
    expect(describeAudit(entry('post.published', {}, null))).toBe('StaffHub published a post.');
  });

  it('an unknown action falls back to actor, action and entity type', () => {
    expect(describeAudit({ ...entry('gizmo.spun'), entityType: 'gizmo' })).toBe(
      'Alex Morgan gizmo.spun gizmo',
    );
  });
});
