import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { api } from '@/api/client';
import { acme, employee, problem, sessionFor } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

describe('session', () => {
  it('on load a refresh restores the session and the organisation', async () => {
    const { router } = renderRoute('/w/acme', {
      handlers: [
        http.post('/api/v1/auth/refresh', () => HttpResponse.json(sessionFor(employee))),
        http.get('/api/v1/organization', () => HttpResponse.json(acme)),
      ],
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/home');
    });
  });

  it('a refresh that answers 401 leaves the visitor signed out, and /w/acme/home goes to /w/acme/login?next=%2Fw%2Facme%2Fhome', async () => {
    const { router } = renderRoute('/w/acme/home');
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/login');
    });
    expect(router.state.location.search).toBe('?next=%2Fw%2Facme%2Fhome');
  });

  it('signed in to acme, /w/acme goes to /w/acme/home', async () => {
    const { router } = renderRoute('/w/acme', { session: { user: employee, organization: acme } });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/home');
    });
  });

  it('a refresh refused with WORKSPACE_EXPIRED shows "This demo has closed" and a "Start a new demo" link to /try', async () => {
    renderRoute('/w/demo-ab12cd34/home', {
      handlers: [http.post('/api/v1/auth/refresh', () => problem(403, 'WORKSPACE_EXPIRED'))],
    });
    expect(await screen.findByRole('heading', { name: 'This demo has closed.' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Start a new demo' })).toHaveAttribute('href', '/try');
  });

  it('a refresh refused with WORKSPACE_SUSPENDED shows the suspended message', async () => {
    renderRoute('/w/acme/home', {
      handlers: [http.post('/api/v1/auth/refresh', () => problem(403, 'WORKSPACE_SUSPENDED'))],
    });
    expect(
      await screen.findByRole('heading', { name: 'This workspace has been suspended.' }),
    ).toBeVisible();
  });

  it('a request refused mid-session with WORKSPACE_EXPIRED ends the session and shows "This demo has closed"', async () => {
    const demo = { ...acme, slug: 'demo-ab12cd34', isSandbox: true };
    renderRoute('/w/demo-ab12cd34/home', {
      session: { user: employee, organization: demo },
      handlers: [http.get('/api/v1/dashboard', () => problem(403, 'WORKSPACE_EXPIRED'))],
    });
    expect(await screen.findByRole('heading', { name: 'This demo has closed.' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Start a new demo' })).toHaveAttribute('href', '/try');
  });

  it('a request refused mid-session with WORKSPACE_SUSPENDED shows the suspended message', async () => {
    renderRoute('/w/acme/home', {
      session: { user: employee, organization: acme },
      handlers: [http.get('/api/v1/dashboard', () => problem(403, 'WORKSPACE_SUSPENDED'))],
    });
    expect(
      await screen.findByRole('heading', { name: 'This workspace has been suspended.' }),
    ).toBeVisible();
  });

  it('a request refused mid-session with ACCOUNT_DISABLED signs out to the sign-in page', async () => {
    const { router } = renderRoute('/w/acme/home', {
      session: { user: employee, organization: acme },
      handlers: [http.get('/api/v1/dashboard', () => problem(401, 'ACCOUNT_DISABLED'))],
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/login');
    });
  });

  it('a 403 for something else (FORBIDDEN) keeps the session', async () => {
    const { router } = renderRoute('/w/acme/home', {
      session: { user: employee, organization: acme },
      handlers: [http.get('/api/v1/dashboard', () => problem(403, 'FORBIDDEN'))],
    });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeVisible();
    expect(router.state.location.pathname).toBe('/w/acme/home');
  });

  it('a sign-out fired by the client mid-session lands on the sign-in page with next= set to the current page', async () => {
    const { router } = renderRoute('/w/acme/leave?year=2026', {
      session: { user: employee, organization: acme },
      handlers: [
        http.get('/api/v1/auth/me', () => problem(401, 'TOKEN_EXPIRED')),
        http.post('/api/v1/auth/refresh', () => problem(401, 'REFRESH_EXPIRED')),
      ],
    });
    await act(async () => {
      await api.GET('/api/v1/auth/me');
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/login');
    });
    expect(router.state.location.search).toBe('?next=%2Fw%2Facme%2Fleave%3Fyear%3D2026');
  });

  it('a refresh that cannot reach the API at load shows "StaffHub can\'t be reached right now." with Try again, not the sign-in page', async () => {
    const { router } = renderRoute('/w/acme/home', {
      handlers: [http.post('/api/v1/auth/refresh', () => HttpResponse.error())],
    });
    expect(
      await screen.findByRole('heading', { name: "StaffHub can't be reached right now." }),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe('/w/acme/home');
  });

  it('a refresh answering 503 at load shows the same page', async () => {
    renderRoute('/w/acme/home', {
      handlers: [http.post('/api/v1/auth/refresh', () => problem(503, 'INTERNAL'))],
    });
    expect(
      await screen.findByRole('heading', { name: "StaffHub can't be reached right now." }),
    ).toBeVisible();
  });

  it('Try again on that page restores the session once the API answers', async () => {
    let up = false;
    const { router } = renderRoute('/w/acme/home', {
      handlers: [
        http.post('/api/v1/auth/refresh', () =>
          up ? HttpResponse.json(sessionFor(employee)) : HttpResponse.error(),
        ),
        http.get('/api/v1/organization', () => HttpResponse.json(acme)),
      ],
    });
    await screen.findByRole('heading', { name: "StaffHub can't be reached right now." });
    up = true;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: /Good (morning|afternoon|evening)/ }),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe('/w/acme/home');
  });

  it("a logout that fails leaves you signed in and says sign-out didn't reach StaffHub", async () => {
    const { router } = renderRoute('/w/acme/home', {
      session: { user: employee, organization: acme },
      handlers: [http.post('/api/v1/auth/logout', () => HttpResponse.error())],
    });
    await userEvent.click(await screen.findByRole('button', { name: /^Account:/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }));
    expect(
      await screen.findByText(
        "Sign-out didn't reach StaffHub. Check your connection and try again.",
      ),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe('/w/acme/home');
  });
});
