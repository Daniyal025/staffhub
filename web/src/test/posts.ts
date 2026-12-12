/** A post as GET /posts lists it, with overrides. */
export const feedPost = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  kind: 'news',
  title: `Post ${id}`,
  summary: `Summary ${id}`,
  coverUrl: null,
  department: null,
  isPinned: false,
  requiresAck: false,
  publishedAt: '2026-12-01T09:00:00.000Z',
  author: { id: 'a', fullName: 'Alex Morgan', jobTitle: 'Admin', avatarUrl: null },
  acknowledgedAt: null,
  ...overrides,
});
