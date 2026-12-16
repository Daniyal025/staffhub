import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { contractFixture } from '@/test/contracts';
import { acme, admin } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const asAdmin = { user: admin, organization: acme };

describe('admin dashboard', () => {
  it('the dashboard shows pending leave, open tickets by status and priority, overdue and unassigned counts as links into the filtered queues', async () => {
    renderRoute('/w/acme/admin', { session: asAdmin });
    expect(await screen.findByRole('heading', { level: 1, name: 'Admin overview' })).toBeVisible();
    const link = (name: RegExp) => screen.getByRole('link', { name });
    expect(
      await screen.findByRole('link', { name: /^7 pending leave requests?$/ }),
    ).toHaveAttribute('href', '/w/acme/admin/leave?status=pending');
    const queue = '/w/acme/admin/helpdesk';
    expect(link(/^10 open$/)).toHaveAttribute('href', `${queue}?status=open`);
    expect(link(/^8 in progress$/)).toHaveAttribute('href', `${queue}?status=in_progress`);
    expect(link(/^12 resolved$/)).toHaveAttribute('href', `${queue}?status=resolved`);
    expect(link(/^10 closed$/)).toHaveAttribute('href', `${queue}?status=closed`);
    expect(link(/^1 urgent$/)).toHaveAttribute('href', `${queue}?priority=urgent`);
    expect(link(/^4 high$/)).toHaveAttribute('href', `${queue}?priority=high`);
    expect(link(/^8 medium$/)).toHaveAttribute('href', `${queue}?priority=medium`);
    expect(link(/^5 low$/)).toHaveAttribute('href', `${queue}?priority=low`);
    expect(link(/^18 overdue tickets$/)).toHaveAttribute('href', `${queue}?overdue=true`);
    expect(link(/^6 unassigned tickets$/)).toHaveAttribute('href', `${queue}?unassigned=true`);
  });

  it('headcount by department and the six-month leave trend render as charts with an equivalent table for screen readers', async () => {
    renderRoute('/w/acme/admin', { session: asAdmin });
    const headcount = await screen.findByRole('table', { name: 'Headcount by department' });
    const rows = within(headcount)
      .getAllByRole('row')
      .slice(1)
      .map((r) => r.textContent);
    expect(rows[0]).toBe('Facilities7');
    expect(rows).toContain('Nursing12');
    expect(rows).toHaveLength(8);
    expect(screen.getByRole('figure', { name: 'Headcount by department' })).toBeInTheDocument();

    const trend = screen.getByRole('table', { name: 'Approved leave days by month' });
    expect(
      within(trend)
        .getAllByRole('row')
        .slice(1)
        .map((r) => r.textContent),
    ).toEqual(['Jul 20260', 'Aug 20260', 'Sep 202614', 'Oct 202624', 'Nov 202620', 'Dec 202615']);
    expect(
      screen.getByRole('figure', { name: 'Approved leave days by month' }),
    ).toBeInTheDocument();
  });

  it('storage and users show as meters: "120 MB of 500 MB", "34 of 50 people"', async () => {
    const dashboard = contractFixture('admin-dashboard') as Record<string, unknown>;
    renderRoute('/w/acme/admin', {
      session: asAdmin,
      handlers: [
        http.get('/api/v1/admin/dashboard', () =>
          HttpResponse.json({
            ...dashboard,
            storage: { usedBytes: 120 * 1024 * 1024, quotaBytes: 500 * 1024 * 1024 },
            users: { active: 34, max: 50 },
          }),
        ),
      ],
    });
    const storage = await screen.findByRole('meter', { name: 'Storage' });
    expect(storage).toHaveAttribute('aria-valuetext', '120 MB of 500 MB');
    expect(screen.getByText('120 MB of 500 MB')).toBeVisible();
    const people = screen.getByRole('meter', { name: 'People' });
    expect(people).toHaveAttribute('aria-valuetext', '34 of 50 people');
    expect(screen.getByText('34 of 50 people')).toBeVisible();
  });
});
