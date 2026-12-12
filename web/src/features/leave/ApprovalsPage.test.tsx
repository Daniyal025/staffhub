import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { contractFixture } from '@/test/contracts';
import { acme, admin } from '@/test/fixtures';
import { leaveRequest, page } from '@/test/leave';
import { renderRoute } from '@/test/render';

const signedIn = { user: admin, organization: acme };
const dashboard = contractFixture('dashboard') as Record<string, unknown>;

describe('approvals', () => {
  it('lists pending requests oldest first; deciding one removes it and updates the sidebar count', async () => {
    let pending = [
      leaveRequest('r1', {
        user: { id: 'u1', fullName: 'Ann Older', jobTitle: 'Nurse', avatarUrl: null },
        createdAt: '2026-12-01T09:00:00.000Z',
        canDecide: true,
        canCancel: false,
      }),
      leaveRequest('r2', {
        user: { id: 'u2', fullName: 'Bea Newer', jobTitle: 'Nurse', avatarUrl: null },
        createdAt: '2026-12-05T09:00:00.000Z',
        canDecide: true,
        canCancel: false,
      }),
    ];
    renderRoute('/w/acme/leave/approvals', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/dashboard', () =>
          HttpResponse.json({ ...dashboard, pendingApprovals: pending.length }),
        ),
        http.get('/api/v1/leave/approvals', () => HttpResponse.json(page(pending))),
        http.post('/api/v1/leave/requests/:id/approve', ({ params }) => {
          pending = pending.filter((r) => r.id !== params.id);
          return HttpResponse.json(leaveRequest(String(params.id), { status: 'approved' }));
        }),
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Approvals' })).toBeVisible();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(await within(nav).findByRole('link', { name: 'Approvals, 2 waiting' })).toBeVisible();
    const items = await screen.findAllByRole('article');
    expect(items[0]).toHaveTextContent('Ann Older');
    expect(items[1]).toHaveTextContent('Bea Newer');
    expect(within(items[0]!).getByRole('link', { name: /Review/ })).toHaveAttribute(
      'href',
      '/w/acme/leave/requests/r1',
    );

    await userEvent.click(within(items[0]!).getByRole('button', { name: 'Approve' }));
    await waitFor(() => {
      expect(screen.queryByText('Ann Older')).toBeNull();
    });
    expect(await within(nav).findByRole('link', { name: 'Approvals, 1 waiting' })).toBeVisible();
  });

  it('rejecting from the list asks for a note in a dialog', async () => {
    let body: unknown;
    renderRoute('/w/acme/leave/approvals', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/leave/approvals', () =>
          HttpResponse.json(page([leaveRequest('r1', { canDecide: true, canCancel: false })])),
        ),
        http.post('/api/v1/leave/requests/:id/reject', async ({ request }) => {
          body = await request.json();
          return HttpResponse.json(leaveRequest('r1', { status: 'rejected' }));
        }),
      ],
    });
    const item = (await screen.findAllByRole('article'))[0]!;
    await userEvent.click(within(item).getByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reject this request?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByText('Say why, so they know what to change.')).toBeVisible();
    await userEvent.type(within(dialog).getByLabelText(/Note/), 'Short-staffed');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await waitFor(() => {
      expect(body).toEqual({ note: 'Short-staffed' });
    });
  });

  it('with nothing waiting it says "Nothing is waiting for you."', async () => {
    renderRoute('/w/acme/leave/approvals', {
      session: signedIn,
      handlers: [http.get('/api/v1/leave/approvals', () => HttpResponse.json(page([])))],
    });
    expect(await screen.findByText('Nothing is waiting for you.')).toBeVisible();
  });

  it('keeps its page in ?page=, and a page past the end shows the last page instead', async () => {
    const asked: string[] = [];
    const { router } = renderRoute('/w/acme/leave/approvals?page=2', {
      session: { user: admin, organization: acme },
      handlers: [
        http.get('/api/v1/leave/approvals', ({ request }) => {
          const p = new URL(request.url).searchParams.get('page') ?? '1';
          asked.push(p);
          return HttpResponse.json({ items: [], page: Number(p), pageSize: 20, total: 20 });
        }),
      ],
    });
    await waitFor(() => {
      expect(router.state.location.search).toBe('');
    });
    expect(asked).toContain('2');
    await waitFor(() => {
      expect(asked.at(-1)).toBe('1');
    });
  });
});
