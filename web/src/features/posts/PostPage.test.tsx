import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { acme, employee, problem } from '@/test/fixtures';
import { feedPost } from '@/test/posts';
import { renderRoute } from '@/test/render';

const signedIn = { user: employee, organization: acme };

const ackServer = () => {
  let acknowledgedAt: string | null = null;
  let posts = 0;
  const post = () =>
    feedPost('p1', {
      kind: 'announcement',
      title: 'Updated code of conduct',
      requiresAck: true,
      acknowledgedAt,
      coverUrl: '/files/cover.png',
      department: { id: 'd1', name: 'Nursing' },
    });
  return {
    acks: () => posts,
    handlers: [
      http.get('/api/v1/posts/:id', () =>
        HttpResponse.json({ ...post(), bodyMd: '## Read this\n\nIt matters.' }),
      ),
      http.get('/api/v1/posts', () =>
        HttpResponse.json({ items: [post()], page: 1, pageSize: 20, total: 1 }),
      ),
      http.post('/api/v1/posts/:id/acknowledge', async () => {
        posts += 1;
        await new Promise((resolve) => setTimeout(resolve, 50));
        acknowledgedAt = '2026-12-09T10:00:00.000Z';
        return HttpResponse.json({ acknowledgedAt });
      }),
    ],
  };
};

describe('post page', () => {
  it('shows the cover, author, date, kind and the body as Markdown', async () => {
    renderRoute('/w/acme/posts/p1', { session: signedIn, handlers: ackServer().handlers });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Updated code of conduct' }),
    ).toBeVisible();
    expect(screen.getByRole('heading', { level: 2, name: 'Read this' })).toBeVisible();
    expect(screen.getByText('Announcement')).toBeVisible();
    expect(screen.getByText(/Alex Morgan/)).toBeVisible();
    expect(screen.getByText('1 December 2026')).toBeVisible();
    expect(screen.getByText('For Nursing')).toBeVisible();
    expect(document.querySelector('img[src="/files/cover.png"]')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Back to News' })).toHaveAttribute(
      'href',
      '/w/acme/posts',
    );
  });

  it('acknowledging updates the post, the feed and the dashboard without a reload', async () => {
    const server = ackServer();
    const { router, queryClient } = renderRoute('/w/acme/posts/p1', {
      session: signedIn,
      handlers: server.handlers,
    });
    queryClient.setQueryData(['dashboard'], { cached: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Acknowledge' }));
    expect(await screen.findByText(/Acknowledged on 9 December 2026/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Acknowledge' })).toBeNull();
    // Home's data is refetched, so its Needs you queue drops the announcement.
    await waitFor(() => {
      expect(queryClient.getQueryData(['dashboard'])).not.toEqual({ cached: true });
    });

    await router.navigate('/w/acme/posts');
    // The list shows what it had, then refetches and draws its rows again.
    await waitFor(() => {
      expect(screen.getByText('Acknowledged')).toBeVisible();
    });
  });

  it('pressing Acknowledge twice quickly sends one request', async () => {
    const server = ackServer();
    renderRoute('/w/acme/posts/p1', { session: signedIn, handlers: server.handlers });
    const button = await screen.findByRole('button', { name: 'Acknowledge' });
    await userEvent.dblClick(button);
    await screen.findByText(/Acknowledged on/);
    expect(server.acks()).toBe(1);
  });

  it('a post that is gone shows "This post isn\'t available."', async () => {
    renderRoute('/w/acme/posts/nope', {
      session: signedIn,
      handlers: [http.get('/api/v1/posts/:id', () => problem(404, 'NOT_FOUND'))],
    });
    expect(await screen.findByText("This post isn't available.")).toBeVisible();
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Back to News' })).toBeVisible();
    });
  });
});
