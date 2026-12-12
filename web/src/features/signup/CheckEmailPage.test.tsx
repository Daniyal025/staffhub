import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter } from 'react-router';
import { AppProviders } from '@/app/providers';
import { routes } from '@/app/router';
import { renderRoute } from '@/test/render';
import { server } from '@/test/server';

vi.mock('@/components/bot-check', () => import('@/test/mock-bot-check'));

function renderWithState() {
  const router = createMemoryRouter(routes, {
    initialEntries: [
      {
        pathname: '/signup/check-email',
        state: { workspace: 'acme-health', email: 'sam@acme.test' },
      },
    ],
  });
  render(
    <AppProviders
      router={router}
      queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      initialSession={{ status: 'signedOut' }}
    />,
  );
}

describe('check-email page', () => {
  it('names the address and resends with { workspace, email, turnstileToken } after a fresh bot check', async () => {
    let body: unknown;
    server.use(
      http.post('/api/v1/signup/resend', async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 202 });
      }),
    );
    renderWithState();
    expect(screen.getByText(/sam@acme\.test/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Send the link again' }));
    expect(await screen.findByText('Complete the bot check.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Complete bot check' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send the link again' }));
    expect(
      await screen.findByText('We sent a new link. It may take a minute to arrive.'),
    ).toBeVisible();
    expect(body).toEqual({
      workspace: 'acme-health',
      email: 'sam@acme.test',
      turnstileToken: 'test-token',
    });
  });

  it('opened directly, it says to check the inbox and links to sign-up', () => {
    renderRoute('/signup/check-email', { session: null });
    expect(screen.getByText('Check your inbox for the link we sent.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Sign up again' })).toHaveAttribute('href', '/signup');
  });
});
