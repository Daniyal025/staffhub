import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { contractFixture } from '@/test/contracts';
import { acme, admin } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const asAdmin = { user: admin, organization: acme };
const alex = {
  id: 'a1000000-0000-4000-8000-000000000001',
  fullName: 'Alex Morgan',
  jobTitle: '',
  avatarUrl: null,
};

const entries = [
  {
    id: 'e2',
    action: 'user.updated',
    entityType: 'user',
    entityId: 'u2',
    actor: alex,
    changes: {
      before: { jobTitle: 'Nurse', bio: null },
      after: { jobTitle: '<b>Senior</b> nurse', bio: 'Night shifts' },
    },
    ip: '203.0.113.7',
    at: '2026-12-10T09:30:00.000Z',
  },
  {
    id: 'e1',
    action: 'post.published',
    entityType: 'post',
    entityId: 'p1',
    actor: null,
    changes: {},
    ip: null,
    at: '2026-12-09T07:00:00.000Z',
  },
];

const PERSON = (contractFixture('admin-users') as { items: { id: string; fullName: string }[] })
  .items[0]!;

describe('audit log', () => {
  it('the audit log lists entries newest first with a sentence, the time and the IP, filtered by entity type, person and dates in the URL', async () => {
    const asked: string[] = [];
    const { router } = renderRoute('/w/acme/admin/audit-log', {
      session: asAdmin,
      handlers: [
        http.get('/api/v1/admin/audit-log', ({ request }) => {
          asked.push(new URL(request.url).search);
          return HttpResponse.json({ items: entries, page: 1, pageSize: 20, total: 2 });
        }),
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Audit log' })).toBeVisible();
    const list = await screen.findByRole('list', { name: 'Audit entries' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]!).getByText('Alex Morgan changed a person.')).toBeVisible();
    expect(within(items[0]!).getByText('203.0.113.7')).toBeVisible();
    expect(within(items[0]!).getByText(/10 Dec 2026/)).toBeVisible();
    expect(within(items[1]!).getByText('StaffHub published a post.')).toBeVisible();

    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Entity type'), 'user');
    await waitFor(() => {
      expect(asked.at(-1)).toContain('entityType=user');
    });
    const person = screen.getByLabelText('Person');
    await waitFor(() => {
      expect(within(person).getByRole('option', { name: PERSON.fullName })).toBeInTheDocument();
    });
    await user.selectOptions(person, PERSON.fullName);
    await waitFor(() => {
      expect(asked.at(-1)).toContain(`actorId=${PERSON.id}`);
    });
    await user.type(screen.getByLabelText('From'), '2026-12-01');
    await waitFor(() => {
      expect(asked.at(-1)).toContain('from=2026-12-01');
    });
    await user.type(screen.getByLabelText('To'), '2026-12-31');
    await waitFor(() => {
      expect(asked.at(-1)).toBe(
        `?page=1&pageSize=20&entityType=user&actorId=${PERSON.id}&from=2026-12-01&to=2026-12-31`,
      );
    });
    expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toEqual({
      entityType: 'user',
      actorId: PERSON.id,
      from: '2026-12-01',
      to: '2026-12-31',
    });
  });

  it("expanding an entry shows each changed field's before and after values as text (markup shown literally)", async () => {
    renderRoute('/w/acme/admin/audit-log', {
      session: asAdmin,
      handlers: [
        http.get('/api/v1/admin/audit-log', () =>
          HttpResponse.json({ items: entries, page: 1, pageSize: 20, total: 2 }),
        ),
      ],
    });
    const list = await screen.findByRole('list', { name: 'Audit entries' });
    const first = within(list).getAllByRole('listitem')[0]!;
    const user = userEvent.setup();
    const toggle = within(first).getByRole('button', { name: 'Show changes' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const table = within(first).getByRole('table', { name: 'Changes' });
    const rows = within(table)
      .getAllByRole('row')
      .map((row) =>
        within(row)
          .getAllByRole(row.querySelector('th[scope="col"]') ? 'columnheader' : 'cell')
          .map((c) => c.textContent),
      );
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((c) => c.textContent),
    ).toEqual(['Field', 'Before', 'After']);
    expect(rows.slice(1)).toEqual([
      ['Job title', 'Nurse', '<b>Senior</b> nurse'],
      ['Bio', 'Empty', 'Night shifts'],
    ]);
    expect(first.querySelector('b')).toBeNull();
    // An entry with nothing recorded offers no toggle.
    expect(
      within(within(list).getAllByRole('listitem')[1]!).queryByRole('button', {
        name: 'Show changes',
      }),
    ).toBeNull();
  });
});
