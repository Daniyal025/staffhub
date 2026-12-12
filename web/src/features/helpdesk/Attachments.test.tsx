import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { browser } from '@/lib/browser';
import { acme, employee, problem } from '@/test/fixtures';
import { people, ticket } from '@/test/helpdesk';
import { renderRoute } from '@/test/render';

const signedIn = { user: employee, organization: acme };
const attachment = (id: string, fileName: string, sizeBytes: number) => ({
  id,
  fileName,
  mime: 'application/pdf',
  sizeBytes,
  uploadedBy: people.sam,
  createdAt: '2026-12-08T10:00:00.000Z',
  downloadUrl: `/files/${id}?sig=abc`,
});

const base = (ticketOverrides: Record<string, unknown> = {}) => [
  http.get('/api/v1/helpdesk/tickets/:id', () => HttpResponse.json(ticket('t1', ticketOverrides))),
  http.get('/api/v1/helpdesk/tickets/:id/comments', () => HttpResponse.json({ items: [] })),
];

describe('attachments', () => {
  it('uploads one file with a progress state, then lists its name and size with a download link', async () => {
    const items = [attachment('a1', 'screenshot.png', 2048)];
    let received: string | null = null;
    renderRoute('/w/acme/helpdesk/tickets/t1', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/helpdesk/tickets/:id/attachments', () => HttpResponse.json({ items })),
        http.post('/api/v1/helpdesk/tickets/:id/attachments', async ({ request }) => {
          const form = await request.formData();
          const file = form.get('file');
          received = file && typeof file !== 'string' ? await file.text() : null;
          await new Promise((resolve) => setTimeout(resolve, 100));
          const created = attachment('a2', 'rota.pdf', 1_572_864);
          items.push(created);
          return HttpResponse.json(created, { status: 201 });
        }),
        ...base(),
      ],
    });
    const region = await screen.findByRole('region', { name: 'Attachments' });
    const first = await within(region).findByRole('link', { name: /screenshot\.png/ });
    expect(first).toHaveAttribute('href', '/files/a1?sig=abc');
    expect(within(region).getByText('2 KB')).toBeVisible();

    const file = new File(['%PDF-1.7'], 'rota.pdf', { type: 'application/pdf' });
    await userEvent.upload(within(region).getByLabelText('Attach a file'), file);
    expect(await within(region).findByText('Uploading rota.pdf…')).toBeVisible();
    expect(await within(region).findByRole('link', { name: /rota\.pdf/ })).toBeVisible();
    expect(within(region).getByText('1.5 MB')).toBeVisible();
    expect(received).toBe('%PDF-1.7');
  });

  it('clicking a file asks for a fresh signed link first, since each lasts 5 minutes', async () => {
    vi.spyOn(browser, 'open').mockImplementation(() => undefined);
    let signed = 0;
    renderRoute('/w/acme/helpdesk/tickets/t1', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/helpdesk/tickets/:id/attachments', () => {
          signed += 1;
          return HttpResponse.json({
            items: [
              {
                ...attachment('a1', 'screenshot.png', 2048),
                downloadUrl: `/files/a1?sig=${signed}`,
              },
            ],
          });
        }),
        ...base(),
      ],
    });
    const region = await screen.findByRole('region', { name: 'Attachments' });
    await userEvent.click(await within(region).findByRole('link', { name: /screenshot\.png/ }));
    await waitFor(() => {
      expect(browser.open).toHaveBeenCalledWith('/files/a1?sig=2');
    });
  });

  it.each([
    [
      415,
      'UNSUPPORTED_FILE_TYPE',
      'Upload a PDF, Word, Excel, PowerPoint, PNG, JPEG or WebP file.',
    ],
    [413, 'STORAGE_QUOTA_EXCEEDED', 'Your workspace has used all of its file storage.'],
  ])('a %i answer shows its message', async (status, code, message) => {
    renderRoute('/w/acme/helpdesk/tickets/t1', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/helpdesk/tickets/:id/attachments', () =>
          HttpResponse.json({ items: [] }),
        ),
        http.post('/api/v1/helpdesk/tickets/:id/attachments', () =>
          problem(status, code, { detail: message }),
        ),
        ...base(),
      ],
    });
    const region = await screen.findByRole('region', { name: 'Attachments' });
    const file = new File(['x'], 'notes.txt', { type: 'text/plain' });
    await userEvent.upload(within(region).getByLabelText('Attach a file'), file, {
      applyAccept: false,
    });
    expect(await within(region).findByRole('alert')).toHaveTextContent(message);
  });

  it('a closed ticket hides upload', async () => {
    renderRoute('/w/acme/helpdesk/tickets/t1', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/helpdesk/tickets/:id/attachments', () =>
          HttpResponse.json({ items: [attachment('a1', 'screenshot.png', 2048)] }),
        ),
        ...base({ status: 'closed', canComment: false }),
      ],
    });
    const region = await screen.findByRole('region', { name: 'Attachments' });
    await within(region).findByRole('link', { name: /screenshot\.png/ });
    await waitFor(() => {
      expect(within(region).queryByLabelText('Attach a file')).toBeNull();
    });
  });
});
