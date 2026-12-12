import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { acme, employee } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

describe('workspace guards', () => {
  it('signed in to acme, opening /w/beta/home shows "You\'re signed in to Acme Health" with "Go to Acme Health" and "Sign out and open beta", and never requests acme data', async () => {
    let dashboardRequests = 0;
    renderRoute('/w/beta/home', {
      session: { user: employee, organization: acme },
      handlers: [
        http.get('/api/v1/dashboard', () => {
          dashboardRequests += 1;
          return HttpResponse.json({});
        }),
      ],
    });
    expect(
      await screen.findByRole('heading', { name: "You're signed in to Acme Health" }),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Go to Acme Health' })).toHaveAttribute(
      'href',
      '/w/acme/home',
    );
    expect(screen.getByRole('button', { name: 'Sign out and open beta' })).toBeVisible();
    expect(dashboardRequests).toBe(0);
  });

  it('"Sign out and open beta" signs out and opens beta\'s sign-in page', async () => {
    let loggedOut = false;
    const { router } = renderRoute('/w/beta/home', {
      session: { user: employee, organization: acme },
      handlers: [
        http.post('/api/v1/auth/logout', () => {
          loggedOut = true;
          return new HttpResponse(null, { status: 204 });
        }),
      ],
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out and open beta' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/beta/login');
    });
    expect(loggedOut).toBe(true);
  });

  it('an unknown path shows the not-found page with a way back', async () => {
    renderRoute('/nowhere', { session: null });
    expect(
      await screen.findByRole('heading', { name: "We couldn't find that page." }),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Go to the start page' })).toHaveAttribute('href', '/');
  });
});
