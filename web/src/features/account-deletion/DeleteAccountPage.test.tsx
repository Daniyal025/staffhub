import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { acme, employee, problem, sessionFor } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const organization = http.get('/api/v1/organization', () => HttpResponse.json(acme));

const fill = async () => {
  await userEvent.type(await screen.findByLabelText('Workspace'), 'acme');
  await userEvent.type(screen.getByLabelText('Email'), 'sam@acme.test');
  await userEvent.type(screen.getByLabelText('Password'), 'my-password-1');
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
};

describe('public account deletion', () => {
  it('signs in with workspace, email and password, confirms, then deletes and signs out', async () => {
    let login: unknown;
    let deleted: unknown;
    let deleteAuth: string | null = null;
    renderRoute('/delete-account', {
      handlers: [
        organization,
        http.post('/api/v1/auth/login', async ({ request }) => {
          login = await request.json();
          return HttpResponse.json(sessionFor(employee, 'delete-token'));
        }),
        http.delete('/api/v1/me', async ({ request }) => {
          deleteAuth = request.headers.get('Authorization');
          deleted = await request.json();
          return new HttpResponse(null, { status: 204 });
        }),
      ],
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Delete your StaffHub account' }),
    ).toBeVisible();
    await fill();
    expect(login).toEqual({ workspace: 'acme', email: 'sam@acme.test', password: 'my-password-1' });

    expect(await screen.findByText(/Signed in as Sam Rivera/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Delete my account permanently' }));
    expect(await screen.findByText('Your account has been deleted.')).toBeVisible();
    expect(deleted).toEqual({ password: 'my-password-1' });
    expect(deleteAuth).toBe('Bearer delete-token');
    expect(screen.queryByRole('button', { name: 'Delete my account permanently' })).toBeNull();
  });

  it('wrong details show the sign-in message and stay on the form', async () => {
    renderRoute('/delete-account', {
      handlers: [
        organization,
        http.post('/api/v1/auth/login', () => problem(401, 'INVALID_CREDENTIALS')),
      ],
    });
    await fill();
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.getByLabelText('Password')).toBeVisible();
  });

  it('"Keep my account" signs out without deleting', async () => {
    let deleted = false;
    let loggedOut = false;
    renderRoute('/delete-account', {
      handlers: [
        organization,
        http.post('/api/v1/auth/login', () => HttpResponse.json(sessionFor(employee))),
        http.post('/api/v1/auth/logout', () => {
          loggedOut = true;
          return new HttpResponse(null, { status: 204 });
        }),
        http.delete('/api/v1/me', () => {
          deleted = true;
          return new HttpResponse(null, { status: 204 });
        }),
      ],
    });
    await fill();
    await userEvent.click(await screen.findByRole('button', { name: 'Keep my account' }));
    await waitFor(() => {
      expect(loggedOut).toBe(true);
    });
    expect(await screen.findByLabelText('Workspace')).toBeVisible();
    expect(deleted).toBe(false);
  });

  it('an owner sees OWNER_MUST_TRANSFER and nothing is deleted', async () => {
    renderRoute('/delete-account', {
      handlers: [
        organization,
        http.post('/api/v1/auth/login', () => HttpResponse.json(sessionFor(employee))),
        http.delete('/api/v1/me', () => problem(409, 'OWNER_MUST_TRANSFER')),
      ],
    });
    await fill();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Delete my account permanently' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Transfer ownership to another admin before deleting your account.',
    );
  });
});
