import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { AdminUser } from './api';
import { contractFixture } from '@/test/contracts';
import { acme, admin, problem } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const session = { user: admin, organization: acme };
const base = () => (contractFixture('admin-users') as { items: AdminUser[] }).items[0]!;

const csv = (text: string) => new File([text], 'people.csv', { type: 'text/csv' });

async function choose(text: string) {
  const user = userEvent.setup();
  await user.upload(await screen.findByLabelText('CSV file'), csv(text));
  return user;
}

describe('CSV invite import', () => {
  it('the import page previews every row with a status, disables "Invite N people" while any row has problems, then posts once and lists who was invited', async () => {
    const posts: unknown[] = [];
    renderRoute('/w/acme/admin/users/import', {
      session,
      handlers: [
        http.post('/api/v1/admin/users/import', async ({ request }) => {
          const body = (await request.json()) as { users: { email: string; fullName: string }[] };
          posts.push(body);
          return HttpResponse.json(
            {
              created: body.users.map((u, i) => ({
                ...base(),
                id: `00000000-0000-4000-8000-00000000000${String(i)}`,
                email: u.email,
                fullName: u.fullName,
              })),
            },
            { status: 201 },
          );
        }),
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Import people' })).toBeVisible();
    let user = await choose(
      'Name,Email,Department\r\nNoor Haddad,noor@acme.test,Nursing\r\nBad Row,,Astronomy\r\n',
    );
    const table = await screen.findByRole('table', { name: 'People in the file' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(within(rows[0]!).getByText('Ready')).toBeVisible();
    expect(within(rows[1]!).getByText('Add an email address.')).toBeVisible();
    expect(within(rows[1]!).getByText('No department called "Astronomy".')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Invite 1 person' })).toBeDisabled();
    expect(screen.getByText('Fix the rows marked in the file and choose it again.')).toBeVisible();

    user = await choose(
      'Name,Email,Department\r\nNoor Haddad,noor@acme.test,Nursing\r\nLi Wei,li@acme.test,\r\n',
    );
    const invite = await screen.findByRole('button', { name: 'Invite 2 people' });
    expect(invite).toBeEnabled();
    await user.dblClick(invite);
    expect(await screen.findByRole('heading', { name: 'Invited 2 people' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Noor Haddad' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Li Wei' })).toBeVisible();
    expect(posts).toHaveLength(1);
    expect(posts[0]).toEqual({
      users: [
        {
          email: 'noor@acme.test',
          fullName: 'Noor Haddad',
          departmentId: 'ad530830-091e-48d0-8f3c-c20651f1871a',
          role: 'employee',
        },
        { email: 'li@acme.test', fullName: 'Li Wei', role: 'employee' },
      ],
    });
  });

  it('a server EMAIL_TAKEN at users.1.email marks preview row 2 and invites no one', async () => {
    renderRoute('/w/acme/admin/users/import', {
      session,
      handlers: [
        http.post('/api/v1/admin/users/import', () =>
          problem(409, 'EMAIL_TAKEN', {
            detail: 'A user with this email already exists',
            errors: [{ path: 'users.1.email', message: 'A user with this email already exists' }],
          }),
        ),
      ],
    });
    const user = await choose('Name,Email\nNoor Haddad,noor@acme.test\nSam Rivera,sam@acme.test\n');
    await user.click(await screen.findByRole('button', { name: 'Invite 2 people' }));
    const table = screen.getByRole('table', { name: 'People in the file' });
    const rows = within(table).getAllByRole('row').slice(1);
    await waitFor(() => {
      expect(within(rows[1]!).getByText('A user with this email already exists')).toBeVisible();
    });
    expect(within(rows[0]!).getByText('Ready')).toBeVisible();
    expect(
      screen.getByText('No one was invited. Fix the marked rows and try again.'),
    ).toBeVisible();
    expect(screen.queryByRole('heading', { name: /Invited/ })).toBeNull();
  });

  it('a CSV saved by Excel in Windows-1252 previews names with their accents intact', async () => {
    renderRoute('/w/acme/admin/users/import', { session });
    // "Name,Email\r\nJosé Müller,jose@acme.test\r\n" in Windows-1252: é is 0xE9, ü is 0xFC.
    const head = new TextEncoder().encode('Name,Email\r\nJos');
    const tail = new TextEncoder().encode('ller,jose@acme.test\r\n');
    const file = new File([head, new Uint8Array([0xe9, 0x20, 0x4d, 0xfc]), tail], 'people.csv', {
      type: 'text/csv',
    });
    const user = userEvent.setup();
    await user.upload(await screen.findByLabelText('CSV file'), file);
    expect(await screen.findByText('José Müller')).toBeVisible();
    expect(screen.queryByText(/\uFFFD/)).toBeNull();
  });

  it('a file without Name and Email columns says so', async () => {
    renderRoute('/w/acme/admin/users/import', { session });
    await choose('Phone\n555\n');
    expect(await screen.findByText('The file needs Name and Email columns.')).toBeVisible();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('Download a template saves a CSV with the import headers', async () => {
    renderRoute('/w/acme/admin/users/import', { session });
    let blob: Blob | null = null;
    Object.assign(URL, {
      createObjectURL: vi.fn((b: Blob) => {
        blob = b;
        return 'blob:t';
      }),
      revokeObjectURL: vi.fn(),
    });
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Download a template' }));
    expect(names).toEqual(['staffhub-import-template.csv']);
    expect(await blob!.text()).toBe('Name,Email,Job title,Department,Role,Hired on\r\n');
  });
});
