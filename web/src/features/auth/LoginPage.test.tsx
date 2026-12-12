import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { acme, employee, problem, sessionFor } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const workspace = http.get('/api/v1/workspaces/:slug', () =>
  HttpResponse.json({ slug: 'acme', name: 'Acme Health' }),
);
const organization = http.get('/api/v1/organization', () => HttpResponse.json(acme));

async function fillAndSubmit(email = 'sam@acme.test', password = 'correct-horse-battery') {
  await userEvent.type(await screen.findByLabelText('Email'), email);
  await userEvent.type(screen.getByLabelText('Password'), password);
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('sign-in page', () => {
  it('shows the workspace name from GET /workspaces/{slug} and signs in with workspace, email and password', async () => {
    let body: unknown;
    const { router } = renderRoute('/w/acme/login', {
      session: null,
      handlers: [
        workspace,
        organization,
        http.post('/api/v1/auth/login', async ({ request }) => {
          body = await request.json();
          return HttpResponse.json(sessionFor(employee));
        }),
      ],
    });
    expect(await screen.findByRole('heading', { name: 'Sign in to Acme Health' })).toBeVisible();
    await fillAndSubmit();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/home');
    });
    expect(body).toEqual({
      workspace: 'acme',
      email: 'sam@acme.test',
      password: 'correct-horse-battery',
    });
  });

  it('after sign-in it returns to a same-workspace next= path', async () => {
    const { router } = renderRoute('/w/acme/login?next=%2Fw%2Facme%2Fleave%3Fyear%3D2026', {
      session: null,
      handlers: [
        workspace,
        organization,
        http.post('/api/v1/auth/login', () => HttpResponse.json(sessionFor(employee))),
      ],
    });
    await fillAndSubmit();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/leave');
    });
    expect(router.state.location.search).toBe('?year=2026');
  });

  it('ignores a next= that leaves /w/acme/', async () => {
    const { router } = renderRoute('/w/acme/login?next=%2Fw%2Fbeta%2Fhome', {
      session: null,
      handlers: [
        workspace,
        organization,
        http.post('/api/v1/auth/login', () => HttpResponse.json(sessionFor(employee))),
      ],
    });
    await fillAndSubmit();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/home');
    });
  });

  it('wrong credentials show the INVALID_CREDENTIALS message next to the form and keep the email', async () => {
    renderRoute('/w/acme/login', {
      session: null,
      handlers: [
        workspace,
        http.post('/api/v1/auth/login', () => problem(401, 'INVALID_CREDENTIALS')),
      ],
    });
    await fillAndSubmit('sam@acme.test', 'wrong-password');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "That email and password don't match an account in this workspace.",
    );
    expect(screen.getByLabelText('Email')).toHaveValue('sam@acme.test');
  });

  it('the submit button is disabled while signing in, so a double click sends one request', async () => {
    let calls = 0;
    renderRoute('/w/acme/login', {
      session: null,
      handlers: [
        workspace,
        organization,
        http.post('/api/v1/auth/login', async () => {
          calls += 1;
          await delay(50);
          return HttpResponse.json(sessionFor(employee));
        }),
      ],
    });
    await userEvent.type(await screen.findByLabelText('Email'), 'sam@acme.test');
    await userEvent.type(screen.getByLabelText('Password'), 'correct-horse-battery');
    const button = screen.getByRole('button', { name: 'Sign in' });
    await userEvent.dblClick(button);
    expect(button).toBeDisabled();
    await waitFor(() => {
      expect(calls).toBe(1);
    });
  });

  it('an unknown workspace slug shows "There\'s no workspace with that name." with a link to find my workspace', async () => {
    renderRoute('/w/nobody/login', {
      session: null,
      handlers: [http.get('/api/v1/workspaces/:slug', () => problem(404, 'WORKSPACE_NOT_FOUND'))],
    });
    expect(await screen.findByText("There's no workspace with that name.")).toBeVisible();
    expect(screen.getByRole('link', { name: 'Find my workspace' })).toHaveAttribute(
      'href',
      '/find-workspace',
    );
    expect(screen.queryByLabelText('Password')).toBeNull();
  });

  it('already signed in to this workspace, the sign-in page opens home', async () => {
    const { router } = renderRoute('/w/acme/login', {
      session: { user: employee, organization: acme },
      handlers: [workspace],
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/home');
    });
  });

  it('links to "Forgot your password?" and back to the start page', async () => {
    renderRoute('/w/acme/login', { session: null, handlers: [workspace] });
    expect(await screen.findByRole('link', { name: 'Forgot your password?' })).toHaveAttribute(
      'href',
      '/w/acme/forgot-password',
    );
    expect(screen.getByRole('link', { name: 'Not your workspace?' })).toHaveAttribute('href', '/');
  });

  it('signing in to beta while signed in to acme signs out of acme first, then logs in to beta', async () => {
    const calls: string[] = [];
    const beta = { ...acme, id: 'beta-id', slug: 'beta', name: 'Beta Clinic' };
    renderRoute('/w/beta/login', {
      session: { user: employee, organization: acme },
      handlers: [
        http.get('/api/v1/workspaces/:slug', () =>
          HttpResponse.json({ slug: 'beta', name: 'Beta Clinic' }),
        ),
        http.get('/api/v1/organization', () => HttpResponse.json(beta)),
        http.post('/api/v1/auth/logout', () => {
          calls.push('logout');
          return new HttpResponse(null, { status: 204 });
        }),
        http.post('/api/v1/auth/login', () => {
          calls.push('login');
          return HttpResponse.json(sessionFor(employee));
        }),
      ],
    });
    await fillAndSubmit();
    await waitFor(() => {
      expect(calls).toEqual(['logout', 'login']);
    });
  });
});
