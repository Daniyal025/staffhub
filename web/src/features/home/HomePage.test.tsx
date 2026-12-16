import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { clock } from '@/lib/clock';
import { contractFixture } from '@/test/contracts';
import { acme, admin, employee, problem } from '@/test/fixtures';
import { renderRoute } from '@/test/render';
import { needsYouItems } from './NeedsYou';

const signedIn = { user: employee, organization: acme };
const dashboard = contractFixture('dashboard') as Record<string, unknown>;
const page = <T,>(items: T[]) => ({ items, page: 1, pageSize: 20, total: items.length });

const post = (id: string, title: string, requiresAck: boolean, acknowledgedAt: string | null) => ({
  id,
  kind: 'announcement',
  title,
  summary: '',
  coverUrl: null,
  department: null,
  isPinned: false,
  requiresAck,
  publishedAt: '2026-12-01T09:00:00.000Z',
  author: { id: 'a', fullName: 'Alex Morgan', jobTitle: 'Admin', avatarUrl: null },
  acknowledgedAt,
});
const approval = (id: string, name: string, createdAt: string) => ({
  id,
  user: { id: `u-${id}`, fullName: name, jobTitle: 'Nurse', avatarUrl: null },
  leaveType: { id: 'lt', name: 'Annual', colour: '#2563EB', isPaid: true },
  startDate: '2026-12-18',
  endDate: '2026-12-21',
  halfDay: false,
  workingDays: 2,
  reason: '',
  status: 'pending',
  decidedBy: null,
  decidedAt: null,
  decisionNote: '',
  createdAt,
  canDecide: true,
  canCancel: false,
});
const ticket = (id: string, reference: string, subject: string) => ({
  id,
  reference,
  subject,
  status: 'resolved',
});

interface QueueOptions {
  posts?: unknown[];
  approvals?: unknown[];
  tickets?: unknown[];
  pendingApprovals?: number;
}
const queue = ({
  posts = [],
  approvals = [],
  tickets = [],
  pendingApprovals,
}: QueueOptions = {}) => {
  const pending = pendingApprovals ?? approvals.length;
  const asked: string[] = [];
  return {
    asked,
    handlers: [
      http.get('/api/v1/dashboard', () =>
        HttpResponse.json({ ...dashboard, pendingApprovals: pending }),
      ),
      http.get('/api/v1/posts', ({ request }) => {
        asked.push(new URL(request.url).search);
        return HttpResponse.json(page(posts));
      }),
      http.get('/api/v1/leave/approvals', () => {
        asked.push('approvals');
        return HttpResponse.json(page(approvals));
      }),
      http.get('/api/v1/helpdesk/tickets', ({ request }) => {
        asked.push(new URL(request.url).search);
        return HttpResponse.json(page(tickets));
      }),
    ],
  };
};

describe('home', () => {
  it('greets by first name with the time of day', async () => {
    vi.spyOn(clock, 'now').mockReturnValue(new Date(2026, 11, 9, 9, 30));
    renderRoute('/w/acme/home', { session: signedIn, handlers: queue().handlers });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Good morning, Sam' }),
    ).toBeVisible();
  });

  it.each([
    [14, 'Good afternoon, Sam'],
    [20, 'Good evening, Sam'],
  ])('at %i:00 it says "%s"', async (hour, greeting) => {
    vi.spyOn(clock, 'now').mockReturnValue(new Date(2026, 11, 9, hour, 0));
    renderRoute('/w/acme/home', { session: signedIn, handlers: queue().handlers });
    expect(await screen.findByRole('heading', { level: 1, name: greeting })).toBeVisible();
  });

  it('"Needs you" lists announcements to acknowledge, leave to decide (oldest first) and resolved tickets, each with an Open link', async () => {
    const { handlers, asked } = queue({
      posts: [
        post('p1', 'New fire drill procedure', true, null),
        post('p2', 'Already read', true, '2026-12-02T09:00:00.000Z'),
        post('p3', 'Just news', false, null),
      ],
      approvals: [
        approval('r2', 'Bea Newer', '2026-12-05T09:00:00.000Z'),
        approval('r1', 'Ann Older', '2026-12-01T09:00:00.000Z'),
      ],
      tickets: [ticket('t1', 'HD-1020', 'Printer on floor 2')],
    });
    renderRoute('/w/acme/home', { session: { user: admin, organization: acme }, handlers });
    const region = await screen.findByRole('region', { name: 'Needs you' });
    const items = await within(region).findAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveTextContent('New fire drill procedure');
    expect(items[1]).toHaveTextContent('Ann Older');
    expect(items[2]).toHaveTextContent('Bea Newer');
    expect(items[3]).toHaveTextContent('HD-1020 Printer on floor 2');
    expect(within(region).getByText('4 waiting')).toBeVisible();
    expect(region).toHaveClass('bg-primary-soft');
    expect(within(items[0]!).getByRole('link', { name: /Open/ })).toHaveAttribute(
      'href',
      '/w/acme/posts/p1',
    );
    expect(within(items[1]!).getByRole('link', { name: /Open/ })).toHaveAttribute(
      'href',
      '/w/acme/leave/requests/r1',
    );
    expect(within(items[3]!).getByRole('link', { name: /Open/ })).toHaveAttribute(
      'href',
      '/w/acme/helpdesk/tickets/t1',
    );
    expect(asked).toContain('?kind=announcement&pageSize=20');
    expect(asked).toContain('?status=resolved&pageSize=5');
  });

  it('does not ask for approvals when none are pending', async () => {
    const { handlers, asked } = queue({ pendingApprovals: 0 });
    renderRoute('/w/acme/home', { session: signedIn, handlers });
    await screen.findByText("You're all caught up.");
    expect(asked).not.toContain('approvals');
  });

  it('with nothing to do it says "You\'re all caught up."', async () => {
    renderRoute('/w/acme/home', { session: signedIn, handlers: queue().handlers });
    const region = await screen.findByRole('region', { name: 'Needs you' });
    expect(await within(region).findByText("You're all caught up.")).toBeVisible();
  });

  it('shows leave balances, your ticket counts, pinned posts and the next holidays', async () => {
    renderRoute('/w/acme/home', { session: signedIn, handlers: queue().handlers });
    const leave = await screen.findByRole('region', { name: 'Your leave' });
    expect(within(leave).getByText('Annual')).toBeVisible();
    expect(within(leave).getByText('17 of 20 days left')).toBeVisible();
    const tickets = screen.getByRole('region', { name: 'Your tickets' });
    expect(within(tickets).getByText('In progress').nextSibling).toHaveTextContent('1');
    expect(within(tickets).getByText('1 past its due time')).toBeVisible();
    const pinned = screen.getByRole('region', { name: 'Pinned' });
    expect(
      within(pinned).getByRole('link', { name: /Welcome to the staff intranet/ }),
    ).toHaveAttribute('href', '/w/acme/posts/16230cc7-d92c-4cf1-8df0-186b0f1f29b8');
    const holidays = screen.getByRole('region', { name: 'Coming up' });
    expect(within(holidays).getByText('Christmas Day')).toBeVisible();
    expect(within(holidays).getByText('Fri 25 Dec')).toBeVisible();
  });

  it('a dashboard error shows the error state with Try again', async () => {
    let attempts = 0;
    renderRoute('/w/acme/home', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/dashboard', () => {
          attempts += 1;
          return attempts === 1 ? problem(500, 'INTERNAL') : HttpResponse.json(dashboard);
        }),
        ...queue().handlers,
      ],
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('region', { name: 'Your leave' })).toBeVisible();
  });
});

describe('needsYouItems', () => {
  it('orders acknowledgements, then decisions oldest first, then resolved tickets', () => {
    const items = needsYouItems({
      unacknowledged: [{ id: 'p1', title: 'Fire drill' }],
      approvals: [
        approval('r2', 'Bea', '2026-12-05T09:00:00.000Z'),
        approval('r1', 'Ann', '2026-12-01T09:00:00.000Z'),
      ],
      resolvedTickets: [{ id: 't1', reference: 'HD-1', subject: 'Printer' }],
    });
    expect(items.map((i) => [i.kind, i.href])).toEqual([
      ['acknowledge', '/posts/p1'],
      ['decide', '/leave/requests/r1'],
      ['decide', '/leave/requests/r2'],
      ['confirm', '/helpdesk/tickets/t1'],
    ]);
  });
});
