import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { acme, owner, problem } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

vi.mock('@/components/bot-check', () => import('@/test/mock-bot-check'));

const demo = {
  ...acme,
  slug: 'demo-ab12cd34',
  name: 'Demo Hospital',
  isSandbox: true,
  expiresAt: '2026-12-10T09:00:00.000Z',
};

describe('try a demo', () => {
  it('after the bot check it posts { turnstileToken }, signs in as the demo admin and opens /w/<demo slug>/home', async () => {
    let body: unknown;
    const { router } = renderRoute('/try', {
      session: null,
      handlers: [
        http.post('/api/v1/sandboxes', async ({ request }) => {
          body = await request.json();
          return HttpResponse.json(
            {
              user: { ...owner, email: 'admin@staffhub.test' },
              accessToken: 'demo-token',
              accessTokenExpiresAt: '2026-12-09T10:00:00.000Z',
              workspace: { slug: demo.slug, name: demo.name, expiresAt: demo.expiresAt },
            },
            { status: 201 },
          );
        }),
        http.get('/api/v1/organization', () => HttpResponse.json(demo)),
      ],
    });
    await userEvent.click(screen.getByRole('button', { name: 'Complete bot check' }));
    await userEvent.click(screen.getByRole('button', { name: 'Open a demo workspace' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/demo-ab12cd34/home');
    });
    expect(body).toEqual({ turnstileToken: 'test-token' });
  });

  it.each([
    ['SANDBOX_CAPACITY', 503, 'Too many demos are running right now. Try again in a few minutes.'],
    ['RATE_LIMITED', 429, 'Too many attempts. Wait a minute and try again.'],
  ] as const)(
    '%s shows its message and keeps the button available',
    async (code, status, message) => {
      renderRoute('/try', {
        session: null,
        handlers: [http.post('/api/v1/sandboxes', () => problem(status, code))],
      });
      await userEvent.click(screen.getByRole('button', { name: 'Complete bot check' }));
      await userEvent.click(screen.getByRole('button', { name: 'Open a demo workspace' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(message);
      expect(screen.getByRole('button', { name: 'Open a demo workspace' })).toBeEnabled();
    },
  );
});
