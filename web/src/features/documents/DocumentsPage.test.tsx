import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { acme, employee } from '@/test/fixtures';
import { documentItem, folder } from '@/test/documents';
import { page } from '@/test/leave';
import { renderRoute } from '@/test/render';

const signedIn = { user: employee, organization: acme };
const folders = http.get('/api/v1/documents/folders', () =>
  HttpResponse.json({
    items: [
      folder('f-policies', 'Policies', null, 2),
      folder('f-hr', 'HR', 'f-policies', 1),
      folder('f-forms', 'Forms', null, 0),
    ],
  }),
);

describe('document library', () => {
  it('nests folders by parentId with document counts; choosing one lists its documents and keeps ?folder= in the URL', async () => {
    const asked: URLSearchParams[] = [];
    const { router } = renderRoute('/w/acme/documents', {
      session: signedIn,
      handlers: [
        folders,
        http.get('/api/v1/documents', ({ request }) => {
          const params = new URL(request.url).searchParams;
          asked.push(params);
          return HttpResponse.json(
            page(
              params.get('folderId') === 'f-hr'
                ? [documentItem('d-leave', 'Leave policy')]
                : [documentItem('d-top', 'Welcome pack', { folder: null })],
            ),
          );
        }),
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Documents' })).toBeVisible();
    const tree = await screen.findByRole('navigation', { name: 'Folders' });
    const policies = await within(tree).findByRole('link', { name: 'Policies, 2 documents' });
    const hr = within(tree).getByRole('link', { name: 'HR, 1 document' });
    expect(policies.closest('li')).toContainElement(hr);

    await userEvent.click(hr);
    expect(await screen.findByRole('link', { name: 'Leave policy' })).toHaveAttribute(
      'href',
      '/w/acme/documents/d-leave',
    );
    expect(asked.at(-1)?.get('folderId')).toBe('f-hr');
    expect(router.state.location.search).toBe('?folder=f-hr');
    expect(hr).toHaveAttribute('aria-current', 'page');
  });

  it('with no folder chosen, top-level documents are listed', async () => {
    let folderId: string | null = 'unset';
    renderRoute('/w/acme/documents', {
      session: signedIn,
      handlers: [
        folders,
        http.get('/api/v1/documents', ({ request }) => {
          folderId = new URL(request.url).searchParams.get('folderId');
          return HttpResponse.json(page([documentItem('d-top', 'Welcome pack', { folder: null })]));
        }),
      ],
    });
    expect(await screen.findByRole('link', { name: 'Welcome pack' })).toBeVisible();
    expect(folderId).toBeNull();
  });

  it('searching lists ranked results across every folder you may see, with the folder name', async () => {
    const asked: URLSearchParams[] = [];
    renderRoute('/w/acme/documents', {
      session: signedIn,
      handlers: [
        folders,
        http.get('/api/v1/documents', ({ request }) => {
          const params = new URL(request.url).searchParams;
          asked.push(params);
          return HttpResponse.json(
            page(
              params.get('q')
                ? [
                    documentItem('d-leave', 'Leave policy', { folder: { id: 'f-hr', name: 'HR' } }),
                    documentItem('d-sick', 'Sick leave form', {
                      folder: { id: 'f-forms', name: 'Forms' },
                    }),
                  ]
                : [],
            ),
          );
        }),
      ],
    });
    await userEvent.type(await screen.findByLabelText('Search documents'), 'leave');
    const results = await screen.findByRole('link', { name: 'Leave policy' });
    expect(results.closest('li')).toHaveTextContent('HR');
    expect(screen.getByRole('link', { name: 'Sick leave form' }).closest('li')).toHaveTextContent(
      'Forms',
    );
    expect(asked.at(-1)?.get('q')).toBe('leave');
    expect(asked.at(-1)?.get('folderId')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Results for “leave”' })).toBeVisible();
  });

  it('an empty folder says "This folder is empty."', async () => {
    renderRoute('/w/acme/documents?folder=f-forms', {
      session: signedIn,
      handlers: [folders, http.get('/api/v1/documents', () => HttpResponse.json(page([])))],
    });
    expect(await screen.findByText('This folder is empty.')).toBeVisible();
  });

  it('no documents at all says admins add them', async () => {
    renderRoute('/w/acme/documents', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/documents/folders', () => HttpResponse.json({ items: [] })),
        http.get('/api/v1/documents', () => HttpResponse.json(page([]))),
      ],
    });
    expect(
      await screen.findByText('No documents yet. Admins add them from the admin panel.'),
    ).toBeVisible();
  });

  it('an unknown folder in the URL falls back to the top level', async () => {
    let folderId: string | null = 'unset';
    renderRoute('/w/acme/documents?folder=nope', {
      session: signedIn,
      handlers: [
        folders,
        http.get('/api/v1/documents', ({ request }) => {
          folderId = new URL(request.url).searchParams.get('folderId');
          return HttpResponse.json(page([documentItem('d-top', 'Welcome pack')]));
        }),
      ],
    });
    await screen.findByRole('link', { name: 'Welcome pack' });
    await waitFor(() => {
      expect(folderId).toBeNull();
    });
  });
});
