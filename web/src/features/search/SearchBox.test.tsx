import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { acme, employee } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const signedIn = { user: employee, organization: acme };
const results = {
  people: [
    {
      id: 'p-1',
      fullName: 'Polly Grant',
      jobTitle: 'Ward Sister',
      avatarUrl: null,
      department: { id: 'd-1', name: 'Nursing' },
    },
  ],
  posts: [
    {
      id: 'post-1',
      kind: 'announcement',
      title: 'New expense policy',
      summary: 'Receipts needed',
      publishedAt: '2026-10-27T02:29:00.000Z',
    },
  ],
  documents: [
    {
      id: 'doc-1',
      title: 'Leave policy',
      folder: { id: 'f-1', name: 'HR policies' },
      updatedAt: '2026-11-15T09:00:00.000Z',
    },
  ],
};

describe('search', () => {
  it('typing "pol" shows grouped results for People, Posts and Documents, each linking to its page', async () => {
    let query = '';
    renderRoute('/w/acme/home', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/search', ({ request }) => {
          query = new URL(request.url).search;
          return HttpResponse.json(results);
        }),
      ],
    });
    await userEvent.type(await screen.findByRole('searchbox', { name: 'Search' }), 'pol');
    const panel = await screen.findByRole('region', { name: 'Search results' });
    expect(await within(panel).findByRole('heading', { name: 'People' })).toBeVisible();
    expect(within(panel).getByRole('heading', { name: 'Posts' })).toBeVisible();
    expect(within(panel).getByRole('heading', { name: 'Documents' })).toBeVisible();
    expect(within(panel).getByRole('link', { name: /Polly Grant/ })).toHaveAttribute(
      'href',
      '/w/acme/directory/p-1',
    );
    expect(within(panel).getByRole('link', { name: /New expense policy/ })).toHaveAttribute(
      'href',
      '/w/acme/posts/post-1',
    );
    expect(within(panel).getByRole('link', { name: /Leave policy/ })).toHaveAttribute(
      'href',
      '/w/acme/documents/doc-1',
    );
    expect(query).toContain('q=pol');
    expect(query).toContain('limit=5');
  });

  it('"/" focuses the search box', async () => {
    renderRoute('/w/acme/home', { session: signedIn });
    const box = await screen.findByRole('searchbox', { name: 'Search' });
    await userEvent.keyboard('/');
    expect(box).toHaveFocus();
  });

  it('search with no results says "Nothing matches "zzz"."', async () => {
    renderRoute('/w/acme/home', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/search', () =>
          HttpResponse.json({ people: [], posts: [], documents: [] }),
        ),
      ],
    });
    await userEvent.type(await screen.findByRole('searchbox', { name: 'Search' }), 'zzz');
    expect(await screen.findByText('Nothing matches "zzz".')).toBeVisible();
  });

  it('Enter opens the search page with up to 20 of each', async () => {
    let limit: string | null = null;
    const { router } = renderRoute('/w/acme/home', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/search', ({ request }) => {
          limit = new URL(request.url).searchParams.get('limit');
          return HttpResponse.json(results);
        }),
      ],
    });
    await userEvent.type(await screen.findByRole('searchbox', { name: 'Search' }), 'policy{Enter}');
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/search');
    });
    expect(router.state.location.search).toBe('?q=policy');
    expect(await screen.findByRole('heading', { name: 'Results for "policy"' })).toBeVisible();
    await waitFor(() => {
      expect(limit).toBe('20');
    });
  });
});
