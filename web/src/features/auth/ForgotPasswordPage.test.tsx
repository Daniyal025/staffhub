import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { renderRoute } from '@/test/render';

it('forgot password posts { workspace, email } and always shows "If that email has an account here, a reset link is on its way."', async () => {
  let body: unknown;
  renderRoute('/w/acme/forgot-password', {
    session: null,
    handlers: [
      http.post('/api/v1/auth/forgot-password', async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 202 });
      }),
    ],
  });
  await userEvent.type(screen.getByLabelText('Email'), ' sam@acme.test ');
  await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
  expect(
    await screen.findByText('If that email has an account here, a reset link is on its way.'),
  ).toBeVisible();
  expect(body).toEqual({ workspace: 'acme', email: 'sam@acme.test' });
  expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute(
    'href',
    '/w/acme/login',
  );
});

it('an email that is not an address is refused before sending', async () => {
  renderRoute('/w/acme/forgot-password', { session: null });
  await userEvent.type(screen.getByLabelText('Email'), 'sam');
  await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
  expect(await screen.findByText('Enter an email address like name@example.com.')).toBeVisible();
});
