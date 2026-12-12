import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { acme, employee, problem } from '@/test/fixtures';
import { renderRoute } from '@/test/render';
import { notificationHref } from './api';

const signedIn = { user: employee, organization: acme };
const note = (i: number, link: string | null = `/leave/requests/req-${i}`) => ({
  id: `n-${i}`,
  type: 'leave.approved',
  title: `Notification ${i}`,
  body: 'Body',
  link,
  readAt: null,
  createdAt: '2026-12-08T09:00:00.000Z',
});

describe('notification bell', () => {
  it('maps an API link onto the workspace', () => {
    expect(notificationHref('acme', '/leave/requests/r1')).toBe('/w/acme/leave/requests/r1');
    expect(notificationHref('acme', null)).toBeNull();
    expect(notificationHref('acme', 'https://evil.test/')).toBeNull();
    expect(notificationHref('acme', '//evil.test/')).toBeNull();
  });

  it('is labelled "Notifications" until the count arrives', async () => {
    renderRoute('/w/acme/home', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/notifications/unread-count', async () => {
          await new Promise((resolve) => setTimeout(resolve, 200));
          return HttpResponse.json({ count: 0 });
        }),
      ],
    });
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeVisible();
    expect(await screen.findByRole('button', { name: 'No unread notifications' })).toBeVisible();
  });

  it('shows the unread count as "3 unread notifications" for screen readers and lists the latest 10', async () => {
    let pageSize: string | null = null;
    renderRoute('/w/acme/home', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/notifications/unread-count', () => HttpResponse.json({ count: 3 })),
        http.get('/api/v1/notifications', ({ request }) => {
          pageSize = new URL(request.url).searchParams.get('pageSize');
          return HttpResponse.json({
            items: Array.from({ length: 10 }, (_, i) => note(i)),
            page: 1,
            pageSize: 10,
            total: 14,
          });
        }),
      ],
    });
    const bell = await screen.findByRole('button', { name: '3 unread notifications' });
    await userEvent.click(bell);
    const panel = await screen.findByRole('dialog', { name: 'Notifications' });
    expect(await within(panel).findAllByRole('link', { name: /Notification \d/ })).toHaveLength(10);
    expect(pageSize).toBe('10');
    expect(within(panel).getByRole('link', { name: 'See all notifications' })).toHaveAttribute(
      'href',
      '/w/acme/notifications',
    );
  });

  it('opening a notification marks it read and navigates to /w/acme/leave/requests/<id>', async () => {
    let marked = '';
    const { router } = renderRoute('/w/acme/home', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/notifications', () =>
          HttpResponse.json({ items: [note(1)], page: 1, pageSize: 10, total: 1 }),
        ),
        http.post('/api/v1/notifications/:id/read', ({ params }) => {
          marked = String(params.id);
          return new HttpResponse(null, { status: 204 });
        }),
      ],
    });
    await userEvent.click(await screen.findByRole('button', { name: /unread notification/ }));
    await userEvent.click(await screen.findByRole('link', { name: /Notification 1/ }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/leave/requests/req-1');
    });
    expect(marked).toBe('n-1');
  });

  it('"Mark all as read" posts read-all and the count drops to 0 without a reload', async () => {
    let unread = 2;
    renderRoute('/w/acme/home', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/notifications/unread-count', () => HttpResponse.json({ count: unread })),
        http.get('/api/v1/notifications', () =>
          HttpResponse.json({ items: [note(1), note(2)], page: 1, pageSize: 10, total: 2 }),
        ),
        http.post('/api/v1/notifications/read-all', () => {
          unread = 0;
          return HttpResponse.json({ updated: 2 });
        }),
      ],
    });
    await userEvent.click(await screen.findByRole('button', { name: '2 unread notifications' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Mark all as read' }));
    expect(await screen.findByRole('button', { name: 'No unread notifications' })).toBeVisible();
  });

  it('the unread count is polled every 60 seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let calls = 0;
    renderRoute('/w/acme/home', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/notifications/unread-count', () => {
          calls += 1;
          return HttpResponse.json({ count: 1 });
        }),
      ],
    });
    await screen.findByRole('button', { name: '1 unread notification' });
    const before = calls;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    await waitFor(() => {
      expect(calls).toBe(before + 1);
    });
    vi.useRealTimers();
  });

  it('a failed notifications load shows the error state, and Try again refetches', async () => {
    let attempts = 0;
    renderRoute('/w/acme/home', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/notifications', () => {
          attempts += 1;
          return attempts === 1
            ? problem(500, 'INTERNAL')
            : HttpResponse.json({ items: [note(1)], page: 1, pageSize: 10, total: 1 });
        }),
      ],
    });
    await userEvent.click(await screen.findByRole('button', { name: /unread notification/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: /Notification 1/ })).toBeVisible();
  });
});

describe('notifications page', () => {
  it('lists notifications, filters to unread only and pages', async () => {
    const asked: string[] = [];
    renderRoute('/w/acme/notifications', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/notifications', ({ request }) => {
          const url = new URL(request.url);
          asked.push(url.search);
          const page = Number(url.searchParams.get('page') ?? '1');
          return HttpResponse.json({
            items: [note(page * 100)],
            page,
            pageSize: 20,
            total: 45,
          });
        }),
      ],
    });
    expect(await screen.findByRole('heading', { name: 'Notifications' })).toBeVisible();
    expect(await screen.findByRole('link', { name: /Notification 100/ })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByRole('link', { name: /Notification 200/ })).toBeVisible();
    expect(screen.getByText('Page 2 of 3')).toBeVisible();
    await userEvent.click(screen.getByLabelText('Unread only'));
    await waitFor(() => {
      expect(asked.at(-1)).toContain('unread=true');
    });
    expect(asked.at(-1)).toContain('page=1');
  });

  it('with none it says "No notifications yet."', async () => {
    renderRoute('/w/acme/notifications', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/notifications', () =>
          HttpResponse.json({ items: [], page: 1, pageSize: 20, total: 0 }),
        ),
      ],
    });
    expect(await screen.findByText('No notifications yet.')).toBeVisible();
  });

  it('a notification is a link to its target, and opening it marks it read', async () => {
    let marked = '';
    renderRoute('/w/acme/notifications', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/notifications', () =>
          HttpResponse.json({
            items: [
              {
                id: 'n1',
                type: 'leave_decided',
                title: 'Your leave was approved',
                body: null,
                link: '/leave/requests/r1',
                readAt: null,
                createdAt: '2026-12-09T09:00:00.000Z',
              },
            ],
            page: 1,
            pageSize: 20,
            total: 1,
          }),
        ),
        http.post('/api/v1/notifications/:id/read', ({ params }) => {
          marked = String(params.id);
          return new HttpResponse(null, { status: 204 });
        }),
      ],
    });
    const link = await screen.findByRole('link', { name: /Your leave was approved/ });
    expect(link).toHaveAttribute('href', '/w/acme/leave/requests/r1');
    await userEvent.click(link);
    await waitFor(() => {
      expect(marked).toBe('n1');
    });
  });
});
