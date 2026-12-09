/** A leave request as the API returns it, with overrides. */
export const leaveRequest = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  user: { id: 'u-sam', fullName: 'Sam Rivera', jobTitle: 'Service Desk Analyst', avatarUrl: null },
  leaveType: { id: 'lt-annual', name: 'Annual', colour: '#2563EB', isPaid: true },
  startDate: '2026-12-14',
  endDate: '2026-12-16',
  halfDay: false,
  workingDays: 3,
  reason: '',
  status: 'pending',
  decidedBy: null,
  decidedAt: null,
  decisionNote: '',
  createdAt: '2026-12-01T09:00:00.000Z',
  canDecide: false,
  canCancel: true,
  ...overrides,
});

export const balance = (
  id: string,
  name: string,
  values: { entitled: number; approved: number; pending: number; available: number | null },
  tracksBalance = true,
) => ({
  leaveType: { id, name, colour: '#2563EB', isPaid: true, tracksBalance },
  year: 2026,
  ...values,
});

export const page = <T>(items: T[], total = items.length) => ({
  items,
  page: 1,
  pageSize: 20,
  total,
});
