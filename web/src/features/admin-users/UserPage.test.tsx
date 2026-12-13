import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { AdminUser } from './api';
import { contractFixture } from '@/test/contracts';
import { acme, admin, problem } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const people = () => (contractFixture('admin-users') as { items: AdminUser[] }).items;
const session = { user: admin, organization: acme };
const nursing = 'ad530830-091e-48d0-8f3c-c20651f1871a';

function aiko(): AdminUser {
  return { ...people().find((p) => p.fullName === 'Aiko Sandoval')! };
}

function serve(person: AdminUser, patches: unknown[] = []) {
  return [
    http.get('/api/v1/admin/users/:id', () => HttpResponse.json(person)),
    http.patch('/api/v1/admin/users/:id', async ({ request }) => {
      const body = (await request.json()) as Partial<AdminUser>;
      patches.push(body);
      Object.assign(person, body);
      return HttpResponse.json(person);
    }),
    http.post('/api/v1/admin/users/:id/deactivate', () => {
      person.isActive = false;
      return HttpResponse.json(person);
    }),
    http.post('/api/v1/admin/users/:id/reactivate', () => {
      person.isActive = true;
      return HttpResponse.json(person);
    }),
  ];
}

describe('admin user page', () => {
  it('the user page edits name, job title, department, manager, role and hired-on', async () => {
    const person = aiko();
    const patches: unknown[] = [];
    renderRoute(`/w/acme/admin/users/${person.id}`, { session, handlers: serve(person, patches) });
    expect(await screen.findByRole('heading', { level: 1, name: 'Aiko Sandoval' })).toBeVisible();
    const user = userEvent.setup();
    const name = screen.getByLabelText('Full name');
    await user.clear(name);
    await user.type(name, 'Aiko S. Sandoval');
    const title = screen.getByLabelText('Job title');
    await user.clear(title);
    await user.type(title, 'Network Lead');
    await user.selectOptions(screen.getByLabelText('Department'), 'Nursing');
    await user.selectOptions(await screen.findByLabelText('Manager'), 'Amara Fontaine');
    await user.selectOptions(screen.getByLabelText('Role'), 'admin');
    const hired = screen.getByLabelText('Hired on');
    await user.clear(hired);
    await user.type(hired, '2025-03-01');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Changes saved.')).toBeVisible();
    expect(patches).toEqual([
      {
        fullName: 'Aiko S. Sandoval',
        jobTitle: 'Network Lead',
        departmentId: nursing,
        managerId: '06392638-f47e-420c-a651-a8cbdea87dec',
        role: 'admin',
        hiredOn: '2025-03-01',
      },
    ]);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Aiko S. Sandoval' }),
    ).toBeVisible();
  });

  it.each([
    ['CANNOT_MODIFY_SELF', 'You cannot change your own role'],
    ['LAST_ADMIN', 'At least one active admin must remain'],
    [
      'MANAGER_CYCLE',
      'A user cannot be their own manager, directly or through the reporting chain',
    ],
    [
      'OWNER_PROTECTED',
      'The organisation owner cannot be changed this way; transfer ownership first',
    ],
  ])('%s shows its message', async (code, detail) => {
    const person = aiko();
    renderRoute(`/w/acme/admin/users/${person.id}`, {
      session,
      handlers: [
        http.patch('/api/v1/admin/users/:id', () => problem(409, code, { detail })),
        ...serve(person),
      ],
    });
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText('Role'), 'admin');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText(detail)).toBeVisible();
  });

  it('Deactivate (confirm) and Reactivate change the status chip; Send reset link confirms "Reset link sent to <email>."', async () => {
    const person = aiko();
    let resets = 0;
    renderRoute(`/w/acme/admin/users/${person.id}`, {
      session,
      handlers: [
        ...serve(person),
        http.post('/api/v1/admin/users/:id/reset-password', () => {
          resets += 1;
          return HttpResponse.json({}, { status: 202 });
        }),
      ],
    });
    const user = userEvent.setup();
    expect(await screen.findByText('Active')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Deactivate' }));
    const dialog = await screen.findByRole('dialog', { name: 'Deactivate Aiko Sandoval?' });
    await user.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    expect(await screen.findByText('Deactivated')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Reactivate' }));
    expect(await screen.findByText('Active')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    const confirm = await screen.findByRole('dialog', { name: 'Send a reset link?' });
    await user.click(within(confirm).getByRole('button', { name: 'Send link' }));
    expect(await screen.findByText(`Reset link sent to ${person.email}.`)).toBeVisible();
    await waitFor(() => {
      expect(resets).toBe(1);
    });
  });

  it('a person who deleted their account is shown read-only', async () => {
    const person = { ...aiko(), isDeleted: true, isActive: false };
    renderRoute(`/w/acme/admin/users/${person.id}`, { session, handlers: serve(person) });
    expect(
      await screen.findByText('This person deleted their account; it cannot be changed.'),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });
});
