import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { clock } from '@/lib/clock';
import { acme, employee, owner, sessionFor } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const demo = {
  ...acme,
  slug: 'demo-ab12cd34',
  name: 'Demo Hospital',
  isSandbox: true,
  expiresAt: '2026-12-10T09:00:00.000Z',
};

describe('demo banner', () => {
  beforeEach(() => {
    vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-12-09T09:30:00.000Z'));
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('says "This demo workspace closes in 23 hours." from organization.expiresAt and the clock', async () => {
    renderRoute('/w/demo-ab12cd34/home', { session: { user: owner, organization: demo } });
    expect(await screen.findByText('This demo workspace closes in 23 hours.')).toBeVisible();
  });

  it('under one hour it says "closes in 40 minutes"', async () => {
    vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-12-10T08:20:00.000Z'));
    renderRoute('/w/demo-ab12cd34/home', { session: { user: owner, organization: demo } });
    expect(await screen.findByText('This demo workspace closes in 40 minutes.')).toBeVisible();
  });

  it('once the closing time has passed it says the demo has closed', async () => {
    vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-12-10T09:03:00.000Z'));
    renderRoute('/w/demo-ab12cd34/home', { session: { user: owner, organization: demo } });
    expect(await screen.findByText('This demo workspace has closed.')).toBeVisible();
    expect(screen.queryByText(/closes in/)).toBeNull();
  });

  it('a real workspace shows no banner', async () => {
    renderRoute('/w/acme/home', { session: { user: owner, organization: acme } });
    await screen.findByRole('region', { name: 'Your leave' });
    expect(screen.queryByText(/This demo workspace closes/)).toBeNull();
  });

  it('"Switch to employee view" posts { persona: "employee" }, replaces the session, clears cached data and opens home', async () => {
    let body: unknown;
    const { router, queryClient } = renderRoute('/w/demo-ab12cd34/leave', {
      session: { user: owner, organization: demo },
      handlers: [
        http.post('/api/v1/sandbox/persona', async ({ request }) => {
          body = await request.json();
          return HttpResponse.json(sessionFor(employee, 'employee-token'));
        }),
        http.get('/api/v1/organization', () => HttpResponse.json(demo)),
      ],
    });
    queryClient.setQueryData(['dashboard'], { cached: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Switch to employee view' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/demo-ab12cd34/home');
    });
    expect(body).toEqual({ persona: 'employee' });
    // The cache was cleared: whatever is there now was loaded for the new person.
    expect(queryClient.getQueryData(['dashboard'])).not.toEqual({ cached: true });
    expect(await screen.findByRole('button', { name: 'Switch to admin view' })).toBeVisible();
  });

  it('as the employee the button reads "Switch to admin view"', async () => {
    renderRoute('/w/demo-ab12cd34/home', { session: { user: employee, organization: demo } });
    expect(await screen.findByRole('button', { name: 'Switch to admin view' })).toBeVisible();
  });
});
