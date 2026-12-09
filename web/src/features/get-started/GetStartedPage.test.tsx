import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { acme, employee, owner, problem } from '@/test/fixtures';
import { renderRoute } from '@/test/render';
import { checklistState } from './checklist';

const signedIn = { user: owner, organization: acme };
const usersTotal = (total: number) =>
  http.get('/api/v1/admin/users', () =>
    HttpResponse.json({ items: [], page: 1, pageSize: 1, total }),
  );

const item = async (name: string) => {
  const heading = await screen.findByRole('heading', { name });
  const li = heading.closest('li');
  if (!li) throw new Error(`no list item for ${name}`);
  return li;
};

describe('getting-started checklist', () => {
  it('lists four items with checkboxes', async () => {
    renderRoute('/w/acme/get-started', { session: signedIn, handlers: [usersTotal(1)] });
    expect(await screen.findByRole('heading', { name: 'Get started' })).toBeVisible();
    for (const name of [
      'Invite your first colleague',
      'Check your departments',
      'Check leave types and public holidays',
      'Check helpdesk categories',
    ]) {
      expect(within(await item(name)).getByRole('img', { name: 'Not done' })).toBeVisible();
    }
  });

  it('"Invite your first colleague" is done when there is more than one user', async () => {
    renderRoute('/w/acme/get-started', { session: signedIn, handlers: [usersTotal(2)] });
    const invite = await item('Invite your first colleague');
    expect(await within(invite).findByRole('img', { name: 'Done' })).toBeVisible();
  });

  it('the invite form posts { fullName, email, role } and says "Invitation sent to …"', async () => {
    let body: unknown;
    let total = 1;
    renderRoute('/w/acme/get-started', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/admin/users', () =>
          HttpResponse.json({ items: [], page: 1, pageSize: 1, total }),
        ),
        http.post('/api/v1/admin/users', async ({ request }) => {
          body = await request.json();
          total = 2;
          return HttpResponse.json({}, { status: 201 });
        }),
      ],
    });
    const invite = await item('Invite your first colleague');
    await userEvent.type(within(invite).getByLabelText('Full name'), 'Priya Shah');
    await userEvent.type(within(invite).getByLabelText('Email'), 'priya@acme.test');
    await userEvent.selectOptions(within(invite).getByLabelText('Role'), 'admin');
    await userEvent.click(within(invite).getByRole('button', { name: 'Send invitation' }));
    expect(await within(invite).findByRole('status')).toHaveTextContent(
      'Invitation sent to priya@acme.test.',
    );
    expect(body).toEqual({ fullName: 'Priya Shah', email: 'priya@acme.test', role: 'admin' });
    expect(await within(invite).findByRole('img', { name: 'Done' })).toBeVisible();
  });

  it.each([
    ['USER_LIMIT_REACHED', 422, 'Your plan allows 25 active people.'],
    ['INVITE_LIMIT_REACHED', 429, 'You have sent 50 invitations today.'],
  ])('%s shows the API detail at the form', async (code, status, detail) => {
    renderRoute('/w/acme/get-started', {
      session: signedIn,
      handlers: [
        usersTotal(1),
        http.post('/api/v1/admin/users', () => problem(status, code, { detail })),
      ],
    });
    const invite = await item('Invite your first colleague');
    await userEvent.type(within(invite).getByLabelText('Full name'), 'Priya Shah');
    await userEvent.type(within(invite).getByLabelText('Email'), 'priya@acme.test');
    await userEvent.click(within(invite).getByRole('button', { name: 'Send invitation' }));
    expect(await within(invite).findByRole('alert')).toHaveTextContent(detail);
  });

  it('each check item shows what the template set up with a link, and "Looks right" marks it done', async () => {
    renderRoute('/w/acme/get-started', { session: signedIn, handlers: [usersTotal(1)] });
    const departments = await item('Check your departments');
    expect(await within(departments).findByText('8 departments')).toBeVisible();
    expect(within(departments).getByRole('link', { name: 'See departments' })).toHaveAttribute(
      'href',
      '/w/acme/departments',
    );
    const leave = await item('Check leave types and public holidays');
    expect(
      await within(leave).findByText('5 leave types and 4 public holidays this year'),
    ).toBeVisible();
    expect(within(leave).getByRole('link', { name: 'See the leave calendar' })).toHaveAttribute(
      'href',
      '/w/acme/leave/calendar',
    );
    const helpdesk = await item('Check helpdesk categories');
    expect(await within(helpdesk).findByText('5 categories')).toBeVisible();
    expect(
      within(helpdesk).getByRole('link', { name: 'See them on a new ticket' }),
    ).toHaveAttribute('href', '/w/acme/helpdesk/new');

    await userEvent.click(within(departments).getByRole('button', { name: 'Looks right' }));
    expect(within(departments).getByRole('img', { name: 'Done' })).toBeVisible();
    expect(checklistState(acme.id).reviewed).toEqual(['departments']);
  });

  it('"Hide this checklist" dismisses it from the sidebar; the page stays reachable', async () => {
    renderRoute('/w/acme/get-started', { session: signedIn, handlers: [usersTotal(1)] });
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Get started' })).toBeVisible();
    await userEvent.click(await screen.findByRole('button', { name: 'Hide this checklist' }));
    await waitFor(() => {
      expect(within(nav).queryByRole('link', { name: 'Get started' })).toBeNull();
    });
    expect(screen.getByRole('heading', { name: 'Get started' })).toBeVisible();
    expect(checklistState(acme.id).dismissed).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Show it in the sidebar' }));
    expect(await within(nav).findByRole('link', { name: 'Get started' })).toBeVisible();
  });

  it('an employee opening get-started is sent to home', async () => {
    const { router } = renderRoute('/w/acme/get-started', {
      session: { user: employee, organization: acme },
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/home');
    });
  });
});
