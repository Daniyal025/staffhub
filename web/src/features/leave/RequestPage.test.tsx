import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { acme, admin, employee, problem } from '@/test/fixtures';
import { leaveRequest } from '@/test/leave';
import { renderRoute } from '@/test/render';

describe('leave request page', () => {
  it('shows the request with its status, dates, working days and decision', async () => {
    renderRoute('/w/acme/leave/requests/r1', {
      session: { user: employee, organization: acme },
      handlers: [
        http.get('/api/v1/leave/requests/:id', () =>
          HttpResponse.json(
            leaveRequest('r1', {
              status: 'rejected',
              canCancel: false,
              reason: 'Family visit',
              decidedBy: {
                id: 'm',
                fullName: 'Jordan Blake',
                jobTitle: 'Manager',
                avatarUrl: null,
              },
              decidedAt: '2026-12-02T09:00:00.000Z',
              decisionNote: 'We are short that week.',
            }),
          ),
        ),
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Annual leave' })).toBeVisible();
    expect(screen.getByText('Rejected')).toBeVisible();
    expect(screen.getByText('Mon 14 Dec to Wed 16 Dec')).toBeVisible();
    expect(screen.getByText('3 working days')).toBeVisible();
    expect(screen.getByText('Family visit')).toBeVisible();
    expect(screen.getByText(/Jordan Blake/)).toBeVisible();
    expect(screen.getByText('We are short that week.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Cancel request' })).toBeNull();
  });

  it('a pending request of yours can be cancelled after a confirm dialog', async () => {
    let status = 'pending';
    renderRoute('/w/acme/leave/requests/r1', {
      session: { user: employee, organization: acme },
      handlers: [
        http.get('/api/v1/leave/requests/:id', () =>
          HttpResponse.json(leaveRequest('r1', { status, canCancel: status === 'pending' })),
        ),
        http.post('/api/v1/leave/requests/:id/cancel', () => {
          status = 'cancelled';
          return HttpResponse.json(leaveRequest('r1', { status, canCancel: false }));
        }),
      ],
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel request' }));
    const dialog = await screen.findByRole('dialog', { name: 'Cancel this request?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep it' }));
    expect(status).toBe('pending');
    expect(screen.getByText('Pending')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel request' }));
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel request' }),
    );
    expect(await screen.findByText('Cancelled')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Cancel request' })).toBeNull();
  });

  it('an approver can approve with an optional note', async () => {
    let body: unknown;
    let status = 'pending';
    renderRoute('/w/acme/leave/requests/r1', {
      session: { user: admin, organization: acme },
      handlers: [
        http.get('/api/v1/leave/requests/:id', () =>
          HttpResponse.json(
            leaveRequest('r1', { status, canDecide: status === 'pending', canCancel: false }),
          ),
        ),
        http.post('/api/v1/leave/requests/:id/approve', async ({ request }) => {
          body = await request.json();
          status = 'approved';
          return HttpResponse.json(
            leaveRequest('r1', { status: 'approved', canDecide: false, canCancel: false }),
          );
        }),
      ],
    });
    expect(await screen.findByText(/Sam Rivera/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Approved')).toBeVisible();
    expect(body).toEqual({});
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('approving here also refreshes the admin leave queue and the admin dashboard', async () => {
    let status = 'pending';
    const { queryClient } = renderRoute('/w/acme/leave/requests/r1', {
      session: { user: admin, organization: acme },
      handlers: [
        http.get('/api/v1/leave/requests/:id', () =>
          HttpResponse.json(
            leaveRequest('r1', { status, canDecide: status === 'pending', canCancel: false }),
          ),
        ),
        http.post('/api/v1/leave/requests/:id/approve', () => {
          status = 'approved';
          return HttpResponse.json(
            leaveRequest('r1', { status: 'approved', canDecide: false, canCancel: false }),
          );
        }),
      ],
    });
    // What the admin saw before opening the request from the queue.
    const queue = ['admin', 'leave', 'requests', { status: 'pending' }];
    queryClient.setQueryData(queue, { items: [], page: 1, pageSize: 20, total: 1 });
    queryClient.setQueryData(['admin', 'dashboard'], {});
    expect(await screen.findByText(/Sam Rivera/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Approved')).toBeVisible();
    expect(queryClient.getQueryState(queue)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(['admin', 'dashboard'])?.isInvalidated).toBe(true);
  });

  it('rejecting needs a note, which is sent', async () => {
    let body: unknown;
    let status = 'pending';
    renderRoute('/w/acme/leave/requests/r1', {
      session: { user: admin, organization: acme },
      handlers: [
        http.get('/api/v1/leave/requests/:id', () =>
          HttpResponse.json(
            leaveRequest('r1', { status, canDecide: status === 'pending', canCancel: false }),
          ),
        ),
        http.post('/api/v1/leave/requests/:id/reject', async ({ request }) => {
          body = await request.json();
          status = 'rejected';
          return HttpResponse.json(
            leaveRequest('r1', { status: 'rejected', canDecide: false, canCancel: false }),
          );
        }),
      ],
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    expect(await screen.findByText('Say why, so they know what to change.')).toBeVisible();
    expect(body).toBeUndefined();
    await userEvent.type(screen.getByLabelText(/Note/), 'Short-staffed that week');
    await userEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(await screen.findByText('Rejected')).toBeVisible();
    expect(body).toEqual({ note: 'Short-staffed that week' });
  });

  it('a request you cannot see shows "We couldn\'t find that request."', async () => {
    renderRoute('/w/acme/leave/requests/nope', {
      session: { user: employee, organization: acme },
      handlers: [http.get('/api/v1/leave/requests/:id', () => problem(404, 'NOT_FOUND'))],
    });
    expect(await screen.findByText("We couldn't find that request.")).toBeVisible();
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Back to Leave' })).toHaveAttribute(
        'href',
        '/w/acme/leave',
      );
    });
  });
});
