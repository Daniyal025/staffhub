import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { acme, admin, employee, owner } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const ownerRow = { ...owner, id: 'owner-id', fullName: 'Olivia Owner', role: 'owner' };

describe('admin guards', () => {
  it('an employee on /w/acme/admin/users sees "This page is for admins." with a link home, and no admin request is sent', async () => {
    const adminCalls: string[] = [];
    renderRoute('/w/acme/admin/users', {
      session: { user: employee, organization: acme },
      handlers: [
        http.all('/api/v1/admin/*', ({ request }) => {
          adminCalls.push(request.url);
          return HttpResponse.json({});
        }),
      ],
    });
    expect(await screen.findByRole('heading', { name: 'This page is for admins.' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute(
      'href',
      '/w/acme/home',
    );
    expect(adminCalls).toEqual([]);
  });

  it('an admin on /w/acme/admin sees the admin overview', async () => {
    renderRoute('/w/acme/admin', { session: { user: admin, organization: acme } });
    expect(await screen.findByRole('heading', { level: 1, name: 'Admin overview' })).toBeVisible();
  });

  it('an admin on an owner-only page is told who the owner is', async () => {
    renderRoute('/w/acme/admin/settings', {
      session: { user: admin, organization: acme },
      handlers: [
        http.get('/api/v1/admin/users', () =>
          HttpResponse.json({ items: [ownerRow], page: 1, pageSize: 100, total: 1 }),
        ),
      ],
    });
    expect(
      await screen.findByText('Only the owner, Olivia Owner, can change these settings.'),
    ).toBeVisible();
  });

  it('the sidebar shows an Admin group to admins and owners only', async () => {
    renderRoute('/w/acme/home', { session: { user: owner, organization: acme } });
    const nav = await screen.findByRole('navigation', { name: 'Admin' });
    const labels = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(labels).toEqual([
      'Overview',
      'Users',
      'Departments',
      'Posts',
      'Leave',
      'Helpdesk',
      'Documents',
      'Audit log',
      'Settings',
    ]);
  });

  it('an employee has no Admin group', async () => {
    renderRoute('/w/acme/home', { session: { user: employee, organization: acme } });
    await screen.findByRole('navigation', { name: 'Main' });
    expect(screen.queryByRole('navigation', { name: 'Admin' })).toBeNull();
  });
});
