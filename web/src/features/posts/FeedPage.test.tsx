import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { acme, employee } from '@/test/fixtures';
import { feedPost } from '@/test/posts';
import { renderRoute } from '@/test/render';

const signedIn = { user: employee, organization: acme };

describe('news feed', () => {
  it('shows pinned posts first with their kind, author and acknowledgement state', async () => {
    renderRoute('/w/acme/posts', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/posts', () =>
          HttpResponse.json({
            items: [
              feedPost('p1', { isPinned: true, kind: 'announcement', title: 'Fire drill' }),
              feedPost('p2', { kind: 'announcement', requiresAck: true, title: 'Code of conduct' }),
              feedPost('p3', { title: 'Canteen menu' }),
            ],
            page: 1,
            pageSize: 20,
            total: 3,
          }),
        ),
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'News' })).toBeVisible();
    const articles = await screen.findAllByRole('article');
    expect(within(articles[0]!).getByText('Pinned')).toBeVisible();
    expect(within(articles[0]!).getByRole('link', { name: 'Fire drill' })).toHaveAttribute(
      'href',
      '/w/acme/posts/p1',
    );
    expect(within(articles[1]!).getByText('Needs acknowledging')).toBeVisible();
    expect(within(articles[2]!).getByText('News')).toBeVisible();
    expect(within(articles[2]!).getByText(/Alex Morgan/)).toBeVisible();
  });

  it('filters by News or Announcements, searches with q, and pages 20 at a time', async () => {
    const asked: URLSearchParams[] = [];
    const { router } = renderRoute('/w/acme/posts', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/posts', ({ request }) => {
          const params = new URL(request.url).searchParams;
          asked.push(params);
          const page = Number(params.get('page') ?? '1');
          return HttpResponse.json({
            items: [feedPost(`page${page}`)],
            page,
            pageSize: 20,
            total: 45,
          });
        }),
      ],
    });
    await screen.findByRole('link', { name: 'Post page1' });
    expect(asked.at(-1)?.get('pageSize')).toBe('20');

    await userEvent.click(screen.getByRole('link', { name: 'Announcements' }));
    await waitFor(() => {
      expect(asked.at(-1)?.get('kind')).toBe('announcement');
    });
    expect(router.state.location.search).toBe('?kind=announcement');
    expect(screen.getByRole('link', { name: 'Announcements' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await userEvent.type(screen.getByRole('searchbox', { name: 'Search news' }), 'drill{Enter}');
    await waitFor(() => {
      expect(asked.at(-1)?.get('q')).toBe('drill');
    });
    expect(asked.at(-1)?.get('kind')).toBe('announcement');

    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByRole('link', { name: 'Post page2' })).toBeVisible();
    expect(asked.at(-1)?.get('page')).toBe('2');
  });

  it('an empty feed says "No posts yet. Announcements from your organisation will appear here."', async () => {
    renderRoute('/w/acme/posts', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/posts', () =>
          HttpResponse.json({ items: [], page: 1, pageSize: 20, total: 0 }),
        ),
      ],
    });
    expect(
      await screen.findByText(
        'No posts yet. Announcements from your organisation will appear here.',
      ),
    ).toBeVisible();
  });

  it('a search with no results says so', async () => {
    renderRoute('/w/acme/posts?q=zzz', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/posts', () =>
          HttpResponse.json({ items: [], page: 1, pageSize: 20, total: 0 }),
        ),
      ],
    });
    expect(await screen.findByText('No posts match "zzz".')).toBeVisible();
  });
});
