import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { acme, owner, problem, sessionFor } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

describe('verify-email page', () => {
  it('asks for the password chosen at sign-up, posts { token, password }, signs in and opens /w/<slug>/get-started', async () => {
    let body: unknown;
    const { router } = renderRoute('/verify-email?token=tok-9', {
      session: null,
      handlers: [
        http.post('/api/v1/signup/verify', async ({ request }) => {
          body = await request.json();
          return HttpResponse.json(sessionFor(owner));
        }),
        http.get('/api/v1/organization', () => HttpResponse.json(acme)),
      ],
    });
    await userEvent.type(screen.getByLabelText('Password'), 'a-long-password');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm and continue' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/get-started');
    });
    expect(body).toEqual({ token: 'tok-9', password: 'a-long-password' });
  });

  it('a wrong password or an expired link says so and keeps the form, since the link still works after a wrong password', async () => {
    renderRoute('/verify-email?token=tok-9', {
      session: null,
      handlers: [
        http.post('/api/v1/signup/verify', () => problem(400, 'VERIFICATION_TOKEN_INVALID')),
      ],
    });
    await userEvent.type(screen.getByLabelText('Password'), 'not-my-password');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm and continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "That password doesn't match this sign-up, or the link has expired.",
    );
    expect(screen.getByLabelText('Password')).toBeVisible();
    expect(screen.getByRole('link', { name: 'sign up again' })).toHaveAttribute('href', '/signup');
  });

  it('a link without a token says it has expired or was already used', () => {
    renderRoute('/verify-email', { session: null });
    expect(screen.getByText('This link has expired or was already used.')).toBeVisible();
    expect(screen.queryByLabelText('Password')).toBeNull();
  });
});
