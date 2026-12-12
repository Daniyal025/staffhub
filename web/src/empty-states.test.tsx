import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { acme, admin, employee } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const page = { items: [], page: 1, pageSize: 20, total: 0 };
const empty = [
  http.get('/api/v1/departments', () => HttpResponse.json({ items: [] })),
  http.get('/api/v1/directory', () => HttpResponse.json(page)),
  http.get('/api/v1/leave/approvals', () => HttpResponse.json(page)),
  http.get('/api/v1/leave/calendar', ({ request }) => {
    const p = new URL(request.url).searchParams;
    return HttpResponse.json({ from: p.get('from'), to: p.get('to'), items: [], holidays: [] });
  }),
  http.get('/api/v1/notifications', () => HttpResponse.json(page)),
];

describe('empty states name the next action', () => {
  it.each([
    ['/w/acme/departments', 'No departments yet.', 'Ask an admin to add your departments.'],
    ['/w/acme/directory', 'No one here yet.', 'Ask an admin to invite your colleagues.'],
    ['/w/acme/leave/approvals', 'Nothing is waiting for you.', 'See the team calendar'],
    ['/w/acme/leave/calendar', 'No one is away in these two weeks.', 'Next 14 days'],
    [
      '/w/acme/notifications',
      'No notifications yet.',
      'Leave decisions, ticket updates and new announcements appear here.',
    ],
  ])('%s (employee)', async (path, title, next) => {
    renderRoute(path, { session: { user: employee, organization: acme }, handlers: empty });
    expect(await screen.findByText(title)).toBeVisible();
    expect(screen.getAllByText(next, { exact: false }).length).toBeGreaterThan(0);
  });

  it.each([
    ['/w/acme/departments', 'Add a department', '/w/acme/admin/departments'],
    ['/w/acme/directory', 'Invite people', '/w/acme/admin/users'],
  ])('%s offers admins a link to %s', async (path, label, href) => {
    renderRoute(path, { session: { user: admin, organization: acme }, handlers: empty });
    expect(await screen.findByRole('link', { name: label })).toHaveAttribute('href', href);
  });
});
