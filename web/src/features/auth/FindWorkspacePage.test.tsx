import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { problem } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

it('find my workspace posts { email } and always shows "If that email has accounts, we\'ve sent it a list."', async () => {
  let body: unknown;
  renderRoute('/find-workspace', {
    session: null,
    handlers: [
      http.post('/api/v1/workspaces/find', async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 202 });
      }),
    ],
  });
  await userEvent.type(screen.getByLabelText('Email'), 'sam@acme.test');
  await userEvent.click(screen.getByRole('button', { name: 'Email me my workspaces' }));
  expect(
    await screen.findByText("If that email has accounts, we've sent it a list."),
  ).toBeVisible();
  expect(body).toEqual({ email: 'sam@acme.test' });
});

it('too many requests show the RATE_LIMITED message', async () => {
  renderRoute('/find-workspace', {
    session: null,
    handlers: [http.post('/api/v1/workspaces/find', () => problem(429, 'RATE_LIMITED'))],
  });
  await userEvent.type(screen.getByLabelText('Email'), 'sam@acme.test');
  await userEvent.click(screen.getByRole('button', { name: 'Email me my workspaces' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Too many attempts. Wait a minute and try again.',
  );
});
