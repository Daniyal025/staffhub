import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { AdminPost } from './api';
import { contractFixture } from '@/test/contracts';
import { acme, admin, problem } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const session = { user: admin, organization: acme };
const nursing = 'ad530830-091e-48d0-8f3c-c20651f1871a';
const POST_ID = 'b0000000-0000-4000-8000-000000000001';

interface PostPage {
  items: Omit<AdminPost, 'bodyMd'>[];
  page: number;
  pageSize: number;
  total: number;
}
const listFixture = () => contractFixture('admin-posts') as PostPage;

function draft(overrides: Partial<AdminPost> = {}): AdminPost {
  return {
    ...listFixture().items[0]!,
    id: POST_ID,
    kind: 'announcement',
    title: 'Winter rota',
    summary: 'The rota for the holidays.',
    bodyMd: 'Shifts are **posted**.',
    status: 'draft',
    publishedAt: null,
    requiresAck: true,
    isPinned: false,
    coverUrl: null,
    department: null,
    acknowledgedCount: 0,
    ...overrides,
  };
}

/** Serves one post and applies the editor's writes to it, like the API. */
function servePost(post: AdminPost, log: string[] = []) {
  return [
    http.get('/api/v1/admin/posts/:id', () => HttpResponse.json(post)),
    http.patch('/api/v1/admin/posts/:id', async ({ request }) => {
      const body = (await request.json()) as Partial<AdminPost>;
      log.push(`PATCH ${JSON.stringify(body)}`);
      Object.assign(post, body);
      return HttpResponse.json(post);
    }),
    http.post('/api/v1/admin/posts/:id/publish', async ({ request }) => {
      const body = (await request.json()) as { publishedAt?: string };
      log.push(`publish ${JSON.stringify(body)}`);
      post.status = 'published';
      post.publishedAt = body.publishedAt ?? new Date().toISOString();
      return HttpResponse.json(post);
    }),
    http.post('/api/v1/admin/posts/:id/unpublish', () => {
      log.push('unpublish');
      post.status = 'draft';
      post.publishedAt = null;
      return HttpResponse.json(post);
    }),
    http.post('/api/v1/admin/posts/:id/archive', () => {
      log.push('archive');
      post.status = 'archived';
      return HttpResponse.json(post);
    }),
    http.delete('/api/v1/admin/posts/:id', () => {
      log.push('delete');
      return new HttpResponse(null, { status: 204 });
    }),
  ];
}

describe('admin posts list', () => {
  it('lists posts with status, kind, audience and acknowledgements, filtered by ?status=&kind=&q=', async () => {
    const asked: string[] = [];
    const page = listFixture();
    page.items[0] = { ...page.items[0]!, ...draft(), title: 'Winter rota', status: 'draft' };
    page.items[1] = {
      ...page.items[1]!,
      title: 'Ward move',
      kind: 'announcement',
      status: 'published',
      requiresAck: true,
      acknowledgedCount: 12,
      department: { id: nursing, name: 'Nursing', slug: 'nursing' },
    };
    const { router } = renderRoute('/w/acme/admin/posts', {
      session,
      handlers: [
        http.get('/api/v1/admin/posts', ({ request }) => {
          asked.push(new URL(request.url).search);
          return HttpResponse.json(page);
        }),
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Posts' })).toBeVisible();
    const table = await screen.findByRole('table', { name: 'Posts' });
    const winter = within(table).getByRole('link', { name: 'Winter rota' }).closest('tr')!;
    expect(within(winter).getByText('Draft')).toBeVisible();
    expect(within(winter).getByText('Announcement')).toBeVisible();
    expect(within(winter).getByText('Everyone')).toBeVisible();
    const ward = within(table).getByRole('link', { name: 'Ward move' }).closest('tr')!;
    expect(within(ward).getByText('Published')).toBeVisible();
    expect(within(ward).getByText('Nursing')).toBeVisible();
    expect(within(ward).getByRole('link', { name: '12 read' })).toHaveAttribute(
      'href',
      `/w/acme/admin/posts/${page.items[1].id}/reads`,
    );

    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Status'), 'scheduled');
    await waitFor(() => {
      expect(asked.at(-1)).toContain('status=scheduled');
    });
    await user.selectOptions(screen.getByLabelText('Kind'), 'news');
    await waitFor(() => {
      expect(asked.at(-1)).toContain('kind=news');
    });
    await user.type(screen.getByLabelText('Search posts'), 'rota');
    await waitFor(() => {
      expect(asked.at(-1)).toBe('?page=1&pageSize=20&status=scheduled&kind=news&q=rota');
    });
    expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toEqual({
      status: 'scheduled',
      kind: 'news',
      q: 'rota',
    });
  });
});

describe('post editor', () => {
  it('New post saves a draft { kind, title, summary, bodyMd, departmentId, isPinned, requiresAck } and opens /admin/posts/:id', async () => {
    let posted: unknown = null;
    const created = draft({ title: 'Theatre reopens' });
    const { router } = renderRoute('/w/acme/admin/posts/new', {
      session,
      handlers: [
        http.post('/api/v1/admin/posts', async ({ request }) => {
          posted = await request.json();
          return HttpResponse.json(created, { status: 201 });
        }),
        ...servePost(created),
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'New post' })).toBeVisible();
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Kind'), 'announcement');
    await user.type(screen.getByLabelText('Title'), 'Theatre reopens');
    await user.type(screen.getByLabelText('Summary'), 'Theatre 2 is back.');
    await user.type(screen.getByLabelText('Body'), 'From **Monday**.');
    await user.selectOptions(await screen.findByLabelText('Audience'), 'Nursing');
    await user.click(screen.getByLabelText('Pin to the top of the feed'));
    await user.click(screen.getByLabelText('Requires acknowledgement'));
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/w/acme/admin/posts/${POST_ID}`);
    });
    expect(posted).toEqual({
      kind: 'announcement',
      title: 'Theatre reopens',
      summary: 'Theatre 2 is back.',
      bodyMd: 'From **Monday**.',
      departmentId: nursing,
      isPinned: true,
      requiresAck: true,
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Edit post' })).toBeVisible();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('the editor has Write and Preview tabs; Preview renders the Markdown with raw HTML as text', async () => {
    renderRoute('/w/acme/admin/posts/new', { session });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Body'), 'Read **this**. <b>raw</b>');
    await user.click(screen.getByRole('tab', { name: 'Preview' }));
    const preview = await screen.findByRole('tabpanel', { name: 'Preview' });
    expect(within(preview).getByText('this').tagName).toBe('STRONG');
    expect(within(preview).getByText(/<b>raw<\/b>/)).toBeVisible();
    await user.click(screen.getByRole('tab', { name: 'Write' }));
    expect(screen.getByLabelText('Body')).toHaveValue('Read **this**. <b>raw</b>');
  });

  it('"Requires acknowledgement" and "Pin" are offered only for announcements', async () => {
    renderRoute('/w/acme/admin/posts/new', { session });
    const user = userEvent.setup();
    const kind = await screen.findByLabelText('Kind');
    expect(kind).toHaveValue('news');
    expect(screen.queryByLabelText('Requires acknowledgement')).toBeNull();
    expect(screen.queryByLabelText('Pin to the top of the feed')).toBeNull();
    await user.selectOptions(kind, 'announcement');
    expect(screen.getByLabelText('Requires acknowledgement')).toBeVisible();
    expect(screen.getByLabelText('Pin to the top of the feed')).toBeVisible();
  });

  it('Publish now posts publish {}', async () => {
    const post = draft();
    const log: string[] = [];
    renderRoute(`/w/acme/admin/posts/${POST_ID}`, { session, handlers: servePost(post, log) });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Publish now' }));
    const status = screen.getByRole('region', { name: 'Publishing' });
    expect(await within(status).findByText('Published')).toBeVisible();
    expect(log).toEqual(['publish {}']);
  });

  describe('scheduling', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-13T12:00:00'));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('Schedule posts { publishedAt } from a local date-time and shows "Scheduled for Mon 14 Dec, 09:00"; a past time is refused in the form', async () => {
      const post = draft();
      const log: string[] = [];
      renderRoute(`/w/acme/admin/posts/${POST_ID}`, { session, handlers: servePost(post, log) });
      const user = userEvent.setup();
      const when = await screen.findByLabelText('Publish at');
      await user.type(when, '2026-12-13T09:00');
      await user.click(screen.getByRole('button', { name: 'Schedule' }));
      expect(await screen.findByText('Choose a time in the future.')).toBeVisible();
      expect(log).toEqual([]);

      await user.clear(when);
      await user.type(when, '2026-12-14T09:00');
      await user.click(screen.getByRole('button', { name: 'Schedule' }));
      expect(await screen.findByText('Scheduled for Mon 14 Dec, 09:00')).toBeVisible();
      expect(log).toEqual([
        `publish ${JSON.stringify({ publishedAt: new Date('2026-12-14T09:00').toISOString() })}`,
      ]);
      const status = screen.getByRole('region', { name: 'Publishing' });
      expect(within(status).getByText('Scheduled')).toBeVisible();
    });
  });

  it('Unpublish, Archive and Delete (confirm) work; POST_INVALID_TRANSITION shows its message', async () => {
    const post = draft({ status: 'published', publishedAt: '2026-12-01T09:00:00.000Z' });
    const log: string[] = [];
    const { router } = renderRoute(`/w/acme/admin/posts/${POST_ID}`, {
      session,
      handlers: servePost(post, log),
    });
    const user = userEvent.setup();
    const status = await screen.findByRole('region', { name: 'Publishing' });
    await user.click(await within(status).findByRole('button', { name: 'Archive' }));
    expect(await within(status).findByText('Archived')).toBeVisible();
    await user.click(within(status).getByRole('button', { name: 'Unpublish' }));
    expect(await within(status).findByText('Draft')).toBeVisible();
    expect(log).toEqual(['archive', 'unpublish']);

    await user.click(within(status).getByRole('button', { name: 'Delete post' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete "Winter rota"?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete post' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/admin/posts');
    });
    expect(log.at(-1)).toBe('delete');
  });

  it('POST_INVALID_TRANSITION shows its message', async () => {
    const post = draft({ status: 'published', publishedAt: '2026-12-01T09:00:00.000Z' });
    renderRoute(`/w/acme/admin/posts/${POST_ID}`, {
      session,
      handlers: [
        http.post('/api/v1/admin/posts/:id/archive', () =>
          problem(409, 'POST_INVALID_TRANSITION', { detail: 'A draft post cannot be archived' }),
        ),
        ...servePost(post),
      ],
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Archive' }));
    expect(await screen.findByText('A draft post cannot be archived')).toBeVisible();
  });

  it('the cover image uploads (field "cover"), previews and can be removed', async () => {
    const post = draft();
    let received: string | null = null;
    renderRoute(`/w/acme/admin/posts/${POST_ID}`, {
      session,
      handlers: [
        http.put('/api/v1/admin/posts/:id/cover', async ({ request }) => {
          const file = (await request.formData()).get('cover');
          received = file && typeof file !== 'string' ? await file.text() : null;
          post.coverUrl = '/files/cover.png';
          return HttpResponse.json(post);
        }),
        http.delete('/api/v1/admin/posts/:id/cover', () => {
          post.coverUrl = null;
          return new HttpResponse(null, { status: 204 });
        }),
        ...servePost(post),
      ],
    });
    const user = userEvent.setup();
    const file = new File(['png'], 'cover.png', { type: 'image/png' });
    await user.upload(await screen.findByLabelText('Upload a cover image'), file);
    expect(await screen.findByRole('img', { name: 'Cover image' })).toHaveAttribute(
      'src',
      '/files/cover.png',
    );
    expect(received).toBe('png');
    await user.click(screen.getByRole('button', { name: 'Remove cover' }));
    await waitFor(() => {
      expect(screen.queryByRole('img', { name: 'Cover image' })).toBeNull();
    });
  });

  it.each([
    [413, 'PAYLOAD_TOO_LARGE', 'The file is larger than 2 MB'],
    [415, 'UNSUPPORTED_FILE_TYPE', 'Upload a PNG, JPEG or WebP image'],
  ])('a %s cover answer shows the API message', async (status, code, detail) => {
    renderRoute(`/w/acme/admin/posts/${POST_ID}`, {
      session,
      handlers: [
        http.put('/api/v1/admin/posts/:id/cover', () => problem(status, code, { detail })),
        ...servePost(draft()),
      ],
    });
    const user = userEvent.setup();
    const file = new File(['x'], 'cover.png', { type: 'image/png' });
    await user.upload(await screen.findByLabelText('Upload a cover image'), file);
    expect(await screen.findByText(detail)).toBeVisible();
  });

  it('publishing shows the post in the employee feed without a reload', async () => {
    const post = draft({ requiresAck: false });
    const feed = contractFixture('posts-feed') as { items: { id: string; title: string }[] };
    const { router, queryClient } = renderRoute(`/w/acme/admin/posts/${POST_ID}`, {
      session,
      handlers: [
        ...servePost(post),
        http.get('/api/v1/posts', () =>
          HttpResponse.json(
            post.status === 'published'
              ? {
                  ...feed,
                  items: [{ ...feed.items[0]!, id: POST_ID, title: post.title }, ...feed.items],
                }
              : feed,
          ),
        ),
      ],
    });
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Publish now' }));
    await waitFor(() => {
      expect(invalidate.mock.calls.map(([f]) => JSON.stringify(f?.queryKey))).toEqual(
        expect.arrayContaining([
          '["posts"]',
          `["post","${POST_ID}"]`,
          '["dashboard"]',
          '["admin","posts"]',
        ]),
      );
    });
    await router.navigate('/w/acme/posts');
    expect(await screen.findByRole('link', { name: /Winter rota/ })).toBeVisible();
  });

  it('leaving the editor with unsaved changes asks "Discard your changes?"', async () => {
    const { router } = renderRoute(`/w/acme/admin/posts/${POST_ID}`, {
      session,
      handlers: servePost(draft()),
    });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Title'), ' (updated)');
    await user.click(screen.getByRole('link', { name: 'Back to Posts' }));
    const dialog = await screen.findByRole('dialog', { name: 'Discard your changes?' });
    await user.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(router.state.location.pathname).toBe(`/w/acme/admin/posts/${POST_ID}`);
    expect(screen.getByLabelText('Title')).toHaveValue('Winter rota (updated)');

    await user.click(screen.getByRole('link', { name: 'Back to Posts' }));
    const again = await screen.findByRole('dialog', { name: 'Discard your changes?' });
    await user.click(within(again).getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/admin/posts');
    });
  });

  it('Save changes sends only the changed fields', async () => {
    const post = draft();
    const log: string[] = [];
    renderRoute(`/w/acme/admin/posts/${POST_ID}`, { session, handlers: servePost(post, log) });
    const user = userEvent.setup();
    const title = await screen.findByLabelText('Title');
    await user.clear(title);
    await user.type(title, 'Holiday rota');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Changes saved.')).toBeVisible();
    expect(log).toEqual([`PATCH ${JSON.stringify({ title: 'Holiday rota' })}`]);
  });
});

describe('read statistics', () => {
  it('reads: "12 of 40 people have acknowledged" with who has and who has not, as two lists', async () => {
    const person = (n: number) => ({
      id: `c0000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`,
      fullName: `Person ${String(n)}`,
      jobTitle: 'Nurse',
      avatarUrl: null,
    });
    renderRoute(`/w/acme/admin/posts/${POST_ID}/reads`, {
      session,
      handlers: [
        ...servePost(draft({ status: 'published', publishedAt: '2026-12-01T09:00:00.000Z' })),
        http.get('/api/v1/admin/posts/:id/acknowledgements', () =>
          HttpResponse.json({
            audienceCount: 40,
            acknowledgedCount: 12,
            acknowledged: Array.from({ length: 12 }, (_, i) => ({
              user: person(i),
              acknowledgedAt: '2026-12-02T10:00:00.000Z',
            })),
            pending: Array.from({ length: 28 }, (_, i) => person(i + 12)),
          }),
        ),
      ],
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Who has read "Winter rota"' }),
    ).toBeVisible();
    expect(screen.getByText('12 of 40 people have acknowledged')).toBeVisible();
    const done = screen.getByRole('list', { name: 'Acknowledged' });
    expect(within(done).getAllByRole('listitem')).toHaveLength(12);
    expect(within(done).getByText('Person 0')).toBeVisible();
    const waiting = screen.getByRole('list', { name: 'Not yet acknowledged' });
    expect(within(waiting).getAllByRole('listitem')).toHaveLength(28);
    expect(within(waiting).getByText('Person 39')).toBeVisible();
  });
});
