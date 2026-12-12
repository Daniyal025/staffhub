import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { browser } from '@/lib/browser';
import { acme, employee, problem } from '@/test/fixtures';
import { documentItem, version } from '@/test/documents';
import { renderRoute } from '@/test/render';

const signedIn = { user: employee, organization: acme };
const versions = [
  version('v3', 3, 'leave-policy-2026.pdf', 1_572_864),
  version('v2', 2, 'leave-policy-2025.pdf', 4096),
  version('v1', 1, 'leave-policy.pdf', 2048),
];
const documentHandler = http.get('/api/v1/documents/:id', () =>
  HttpResponse.json({
    ...documentItem('d1', 'Leave policy', { current: versions[0] }),
    versions,
  }),
);

beforeEach(() => {
  vi.spyOn(browser, 'open').mockImplementation(() => undefined);
});

describe('document page', () => {
  it('lists every version, newest first, with who uploaded it, when, file name and size', async () => {
    renderRoute('/w/acme/documents/d1', { session: signedIn, handlers: [documentHandler] });
    expect(await screen.findByRole('heading', { level: 1, name: 'Leave policy' })).toBeVisible();
    expect(screen.getByText('How we work.')).toBeVisible();
    const list = screen.getByRole('list', { name: 'Versions' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Version 3');
    expect(items[0]).toHaveTextContent('Current');
    expect(items[0]).toHaveTextContent('leave-policy-2026.pdf');
    expect(items[0]).toHaveTextContent('1.5 MB');
    expect(items[0]).toHaveTextContent('Sam Rivera');
    expect(items[0]).toHaveTextContent('3 Dec 2026');
    expect(items[2]).toHaveTextContent('Version 1');
  });

  it('Download asks for a link (with versionId for an older version) and goes to it', async () => {
    const asked: (string | null)[] = [];
    renderRoute('/w/acme/documents/d1', {
      session: signedIn,
      handlers: [
        documentHandler,
        http.get('/api/v1/documents/:id/download', ({ request }) => {
          const versionId = new URL(request.url).searchParams.get('versionId');
          asked.push(versionId);
          return HttpResponse.json({
            url: `/files/d1?v=${versionId ?? 'current'}&sig=abc`,
            fileName: 'leave-policy.pdf',
            expiresAt: '2026-12-12T10:05:00.000Z',
          });
        }),
      ],
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Download' }));
    await waitFor(() => {
      expect(browser.open).toHaveBeenCalledWith('/files/d1?v=current&sig=abc');
    });
    const list = screen.getByRole('list', { name: 'Versions' });
    await userEvent.click(within(list).getByRole('button', { name: 'Download version 2' }));
    await waitFor(() => {
      expect(browser.open).toHaveBeenLastCalledWith('/files/d1?v=v2&sig=abc');
    });
    expect(asked).toEqual([null, 'v2']);
  });

  it('a link with an unsafe scheme is never followed', async () => {
    renderRoute('/w/acme/documents/d1', {
      session: signedIn,
      handlers: [
        documentHandler,
        http.get('/api/v1/documents/:id/download', () =>
          HttpResponse.json({
            url: 'javascript:alert(1)',
            fileName: 'x.pdf',
            expiresAt: '2026-12-12T10:05:00.000Z',
          }),
        ),
      ],
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Download' }));
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(browser.open).not.toHaveBeenCalled();
  });

  it('a file name with markup shows literally', async () => {
    const odd = [version('v1', 1, '<img src=x onerror=alert(1)>.pdf')];
    renderRoute('/w/acme/documents/d1', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/documents/:id', () =>
          HttpResponse.json({ ...documentItem('d1', 'Odd', { current: odd[0] }), versions: odd }),
        ),
      ],
    });
    expect(await screen.findByText('<img src=x onerror=alert(1)>.pdf')).toBeVisible();
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });

  it('a download error shows its message and keeps the page', async () => {
    renderRoute('/w/acme/documents/d1', {
      session: signedIn,
      handlers: [
        documentHandler,
        http.get('/api/v1/documents/:id/download', () =>
          problem(500, 'INTERNAL', { detail: 'Something went wrong on our side.' }),
        ),
      ],
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Download' }));
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'Leave policy' })).toBeVisible();
    expect(browser.open).not.toHaveBeenCalled();
  });

  it('a document you cannot see shows "We couldn\'t find that document."', async () => {
    renderRoute('/w/acme/documents/nope', {
      session: signedIn,
      handlers: [http.get('/api/v1/documents/:id', () => problem(404, 'NOT_FOUND'))],
    });
    expect(await screen.findByText("We couldn't find that document.")).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to Documents' })).toHaveAttribute(
      'href',
      '/w/acme/documents',
    );
  });
});
