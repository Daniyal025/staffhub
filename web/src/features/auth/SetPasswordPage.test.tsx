import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { problem } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const invite = http.get('/api/v1/auth/password-tokens/:token', () =>
  HttpResponse.json({
    purpose: 'invite',
    email: 'erin@acme.test',
    fullName: 'Erin Okafor',
    workspace: { slug: 'acme', name: 'Acme Health' },
  }),
);

describe('set-password page', () => {
  it('reads the token, greets the person, names the workspace, and on success opens /w/<slug>/login with "Your password is set. Sign in to continue."', async () => {
    let body: unknown;
    const { router } = renderRoute('/set-password?token=tok-123', {
      session: null,
      handlers: [
        invite,
        http.post('/api/v1/auth/reset-password', async ({ request }) => {
          body = await request.json();
          return new HttpResponse(null, { status: 204 });
        }),
        http.get('/api/v1/workspaces/:slug', () =>
          HttpResponse.json({ slug: 'acme', name: 'Acme Health' }),
        ),
      ],
    });
    expect(await screen.findByText(/Hi Erin Okafor/)).toBeVisible();
    expect(screen.getByText(/Acme Health/)).toBeVisible();
    await userEvent.type(screen.getByLabelText('New password'), 'a-long-new-password');
    await userEvent.click(screen.getByRole('button', { name: 'Set password' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/login');
    });
    expect(body).toEqual({ token: 'tok-123', newPassword: 'a-long-new-password' });
    expect(await screen.findByText('Your password is set. Sign in to continue.')).toBeVisible();
    expect(screen.getByLabelText('Email')).toHaveValue('erin@acme.test');
  });

  it('an invalid token shows "This link has expired or was already used." and no form', async () => {
    renderRoute('/reset-password?token=old', {
      session: null,
      handlers: [
        http.get('/api/v1/auth/password-tokens/:token', () =>
          problem(400, 'PASSWORD_TOKEN_INVALID'),
        ),
      ],
    });
    expect(await screen.findByText('This link has expired or was already used.')).toBeVisible();
    expect(screen.queryByLabelText('New password')).toBeNull();
  });

  it('a link without a token shows the same message', async () => {
    renderRoute('/set-password', { session: null });
    expect(await screen.findByText('This link has expired or was already used.')).toBeVisible();
  });

  it('a new password shorter than 10 characters is refused before sending', async () => {
    let sent = false;
    renderRoute('/reset-password?token=tok-123', {
      session: null,
      handlers: [
        invite,
        http.post('/api/v1/auth/reset-password', () => {
          sent = true;
          return new HttpResponse(null, { status: 204 });
        }),
      ],
    });
    await userEvent.type(await screen.findByLabelText('New password'), 'short');
    await userEvent.click(screen.getByRole('button', { name: 'Set password' }));
    expect(await screen.findByText('Use at least 10 characters.')).toBeVisible();
    expect(sent).toBe(false);
  });
});
