const sam = {
  id: 'u-sam',
  fullName: 'Sam Rivera',
  jobTitle: 'Service Desk Analyst',
  avatarUrl: null,
};
const alex = {
  id: 'u-alex',
  fullName: 'Alex Morgan',
  jobTitle: 'Intranet Administrator',
  avatarUrl: null,
};

/** A ticket as the API returns it, with overrides. */
export const ticket = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  reference: 'HD-1017',
  subject: 'Cannot sign in to the rostering system',
  category: { id: 'cat-it', name: 'IT' },
  priority: 'medium',
  status: 'open',
  requester: sam,
  assignee: alex,
  dueAt: '2026-12-11T10:00:00.000Z',
  isOverdue: false,
  resolvedAt: null,
  satisfaction: null,
  ratedAt: null,
  createdAt: '2026-12-08T10:00:00.000Z',
  updatedAt: '2026-12-08T10:00:00.000Z',
  canComment: true,
  canReopen: false,
  canClose: false,
  canRate: false,
  canManage: false,
  description: 'It says my password is wrong.',
  ...overrides,
});

export const comment = (id: string, body: string, overrides: Record<string, unknown> = {}) => ({
  id,
  author: alex,
  body,
  isInternal: false,
  createdAt: '2026-12-08T11:00:00.000Z',
  ...overrides,
});

export const people = { sam, alex };
