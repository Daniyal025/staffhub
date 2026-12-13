import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { AdminUser } from './api';
import { contractFixture } from '@/test/contracts';
import { acme, admin, problem } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

interface UserPage {
  items: AdminUser[];
  page: number;
  pageSize: number;
  total: number;
}
const fixture = () => contractFixture('admin-users') as UserPage;
const nursing = 'ad530830-091e-48d0-8f3c-c20651f1871a';
const session = { user: admin, organization: acme };

describe('admin users list', () => {
  it('the users list filters by search, department, role and status in the URL and pages with ?page=', async () => {
    const asked: string[] = [];
    const { router } = renderRoute('/w/acme/admin/users', {
      session,
      handlers: [
        http.get('/api/v1/admin/users', ({ request }) => {
          asked.push(new URL(request.url).search);
          return HttpResponse.json(fixture());
        }),
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Users' })).toBeVisible();
    const table = await screen.findByRole('table', { name: 'People in this workspace' });
    expect(within(table).getByRole('link', { name: 'Aiko Sandoval' })).toHaveAttribute(
      'href',
      '/w/acme/admin/users/a4a3aea9-cc3c-46ea-a68c-28845d8aeacc',
    );

    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Search people'), 'aiko');
    await waitFor(() => {
      expect(router.state.location.search).toBe('?search=aiko');
    });
    // The page has rendered the new URL once it has asked for it.
    await waitFor(() => {
      expect(asked.at(-1)).toContain('search=aiko');
    });
    await user.selectOptions(await screen.findByLabelText('Department'), 'Nursing');
    await user.selectOptions(screen.getByLabelText('Role'), 'admin');
    await user.selectOptions(screen.getByLabelText('Status'), 'inactive');
    await waitFor(() => {
      expect(new URLSearchParams(router.state.location.search).get('status')).toBe('inactive');
    });
    const search = new URLSearchParams(router.state.location.search);
    expect(Object.fromEntries(search)).toEqual({
      search: 'aiko',
      departmentId: nursing,
      role: 'admin',
      status: 'inactive',
    });
    await waitFor(() => {
      expect(asked.at(-1)).toBe(
        `?page=1&pageSize=20&search=aiko&departmentId=${nursing}&role=admin&status=inactive`,
      );
    });

    await user.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => {
      expect(new URLSearchParams(router.state.location.search).get('page')).toBe('2');
    });
    await waitFor(() => {
      expect(asked.at(-1)).toContain('page=2&');
    });
  });

  it('Invite person posts the form and the new person appears in the list and the directory without a reload', async () => {
    const people = fixture();
    let posted: unknown = null;
    const { queryClient } = renderRoute('/w/acme/admin/users', {
      session,
      handlers: [
        http.get('/api/v1/admin/users', () => HttpResponse.json(people)),
        http.post('/api/v1/admin/users', async ({ request }) => {
          posted = await request.json();
          const created = {
            ...people.items[0]!,
            id: '0b9f2a55-1111-4222-8333-444455556666',
            fullName: 'Noor Haddad',
            email: 'noor@acme.test',
            jobTitle: 'Pharmacist',
          };
          people.items.unshift(created);
          return HttpResponse.json(created, { status: 201 });
        }),
      ],
    });
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Invite person' }));
    const dialog = await screen.findByRole('dialog', { name: 'Invite a person' });
    await user.type(within(dialog).getByLabelText('Full name'), 'Noor Haddad');
    await user.type(within(dialog).getByLabelText('Email'), 'noor@acme.test');
    await user.type(within(dialog).getByLabelText('Job title'), 'Pharmacist');
    await user.selectOptions(within(dialog).getByLabelText('Department'), 'Nursing');
    await user.click(within(dialog).getByRole('button', { name: 'Send invitation' }));

    expect(await screen.findByRole('link', { name: 'Noor Haddad' })).toBeVisible();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText('Invitation sent to noor@acme.test.')).toBeVisible();
    expect(posted).toEqual({
      fullName: 'Noor Haddad',
      email: 'noor@acme.test',
      jobTitle: 'Pharmacist',
      departmentId: nursing,
      role: 'employee',
    });
    const keys = invalidate.mock.calls.map(([filters]) => JSON.stringify(filters?.queryKey));
    expect(keys).toEqual(
      expect.arrayContaining([
        '["admin","users"]',
        '["directory"]',
        '["departments"]',
        '["dashboard"]',
        '["admin","dashboard"]',
      ]),
    );
  });

  it.each([
    ['USER_LIMIT_REACHED', 422, 'This workspace has reached its limit of 50 active users'],
    [
      'INVITE_LIMIT_REACHED',
      429,
      'This workspace has sent its daily limit of invitations; try again tomorrow',
    ],
  ])(
    '%s shows the API message in the invite dialog, which stays filled',
    async (code, status, detail) => {
      renderRoute('/w/acme/admin/users', {
        session,
        handlers: [http.post('/api/v1/admin/users', () => problem(status, code, { detail }))],
      });
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Invite person' }));
      const dialog = await screen.findByRole('dialog', { name: 'Invite a person' });
      await user.type(within(dialog).getByLabelText('Full name'), 'Noor Haddad');
      await user.type(within(dialog).getByLabelText('Email'), 'noor@acme.test');
      await user.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
      expect(await within(dialog).findByText(detail)).toBeVisible();
      expect(within(dialog).getByLabelText('Full name')).toHaveValue('Noor Haddad');
      expect(within(dialog).getByLabelText('Email')).toHaveValue('noor@acme.test');
    },
  );

  it('Export CSV downloads the current filters as staffhub-users.csv', async () => {
    let query = '';
    renderRoute(`/w/acme/admin/users?role=admin&status=active&departmentId=${nursing}`, {
      session,
      handlers: [
        http.get('/api/v1/admin/users/export.csv', ({ request }) => {
          query = new URL(request.url).search;
          return new HttpResponse('Name,Email\r\n', { headers: { 'Content-Type': 'text/csv' } });
        }),
      ],
    });
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Export CSV' }));
    await waitFor(() => {
      expect(names).toEqual(['staffhub-users.csv']);
    });
    expect(Object.fromEntries(new URLSearchParams(query))).toEqual({
      departmentId: nursing,
      role: 'admin',
      status: 'active',
    });
  });
});
