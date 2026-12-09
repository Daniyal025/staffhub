import { act, screen, waitFor } from '@testing-library/react';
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
});
