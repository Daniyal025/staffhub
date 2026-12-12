import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { clock } from '@/lib/clock';
import { acme, employee, problem } from '@/test/fixtures';
import { balance, leaveRequest } from '@/test/leave';
import { renderRoute } from '@/test/render';

const signedIn = { user: employee, organization: acme };

const handlers = ({ onCreate }: { onCreate?: (body: unknown) => void } = {}) => {
  let available = 17;
  return [
    http.get('/api/v1/leave/types', () =>
      HttpResponse.json({
        items: [
          { id: 'lt-annual', name: 'Annual', colour: '#2563EB', isPaid: true },
          { id: 'lt-sick', name: 'Sick', colour: '#DC2626', isPaid: true },
        ],
      }),
    ),
    http.get('/api/v1/leave/balances', () =>
      HttpResponse.json({
        year: 2026,
        items: [
          balance('lt-annual', 'Annual', { entitled: 20, approved: 3, pending: 0, available }),
          balance('lt-sick', 'Sick', { entitled: 10, approved: 0, pending: 0, available: 2 }),
        ],
      }),
    ),
    http.get('/api/v1/leave/working-days', ({ request }) => {
      const p = new URL(request.url).searchParams;
      if (p.get('halfDay') === 'true') return HttpResponse.json({ workingDays: 0.5 });
      const start = Number(p.get('startDate')?.slice(8));
      const end = Number(p.get('endDate')?.slice(8));
      return HttpResponse.json({ workingDays: end - start + 1 });
    }),
    http.post('/api/v1/leave/requests', async ({ request }) => {
      const body = await request.json();
      onCreate?.(body);
      await new Promise((resolve) => setTimeout(resolve, 50));
      available = 14;
      return HttpResponse.json(leaveRequest('new-1'), { status: 201 });
    }),
  ];
};

const fill = async (start: string, end: string) => {
  await screen.findByRole('option', { name: 'Annual' });
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Leave type' }), 'Annual');
  await userEvent.type(screen.getByLabelText('First day'), start);
  await userEvent.type(screen.getByLabelText('Last day'), end);
};

const setLastDay = async (value: string) => {
  await userEvent.clear(screen.getByLabelText('Last day'));
  await userEvent.type(screen.getByLabelText('Last day'), value);
};

beforeEach(() => {
  vi.spyOn(clock, 'now').mockReturnValue(new Date(2026, 11, 9, 10, 0));
});

describe('request leave', () => {
  it('shows the working-day count live as dates change', async () => {
    renderRoute('/w/acme/leave/new', { session: signedIn, handlers: handlers() });
    await fill('2026-12-14', '2026-12-16');
    expect(await screen.findByText('3 working days')).toBeVisible();
    await setLastDay('2026-12-14');
    expect(await screen.findByText('1 working day')).toBeVisible();
  });

  it("shows the chosen type's available days and warns when the count exceeds them", async () => {
    renderRoute('/w/acme/leave/new', { session: signedIn, handlers: handlers() });
    await fill('2026-12-14', '2026-12-16');
    expect(await screen.findByText('You have 17 days of Annual left.')).toBeVisible();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Leave type' }), 'Sick');
    expect(await screen.findByText('You have 2 days of Sick left.')).toBeVisible();
    expect(
      await screen.findByText(
        "This is more than the 2 days you have left, so it can't be approved.",
      ),
    ).toBeVisible();
  });

  it('half day is offered only when the first and last day are the same date', async () => {
    renderRoute('/w/acme/leave/new', { session: signedIn, handlers: handlers() });
    await fill('2026-12-14', '2026-12-16');
    expect(screen.queryByLabelText('Half day')).toBeNull();
    await setLastDay('2026-12-14');
    await userEvent.click(await screen.findByLabelText('Half day'));
    expect(await screen.findByText('Half a working day')).toBeVisible();
  });

  it('submitting posts the request, opens it, and leave data refreshes without a reload', async () => {
    let body: unknown;
    const { router, queryClient } = renderRoute('/w/acme/leave/new', {
      session: signedIn,
      handlers: handlers({
        onCreate: (b) => {
          body = b;
        },
      }),
    });
    await fill('2026-12-14', '2026-12-16');
    await screen.findByText('You have 17 days of Annual left.');
    await userEvent.type(screen.getByLabelText('Reason (optional)'), 'Family visit');
    await userEvent.click(screen.getByRole('button', { name: 'Request leave' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/leave/requests/new-1');
    });
    expect(body).toEqual({
      leaveTypeId: 'lt-annual',
      startDate: '2026-12-14',
      endDate: '2026-12-16',
      halfDay: false,
      reason: 'Family visit',
    });
    // The balance is fetched again, so it shows the days the new request takes.
    await waitFor(() => {
      const items = queryClient.getQueryData<{ available: number | null }[]>([
        'leave',
        'balances',
        2026,
      ]);
      expect(items?.[0]?.available).toBe(14);
    });
  });

  it('double-clicking "Request leave" sends one request', async () => {
    let posts = 0;
    const { router } = renderRoute('/w/acme/leave/new', {
      session: signedIn,
      handlers: handlers({
        onCreate: () => {
          posts += 1;
        },
      }),
    });
    await fill('2026-12-14', '2026-12-16');
    await userEvent.dblClick(screen.getByRole('button', { name: 'Request leave' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/leave/requests/new-1');
    });
    expect(posts).toBe(1);
  });

  it.each([
    ['LEAVE_OVERLAP', 409, 'You already have leave booked on some of these days.'],
    ['LEAVE_INSUFFICIENT_BALANCE', 422, "You don't have enough days left of this leave type."],
  ])('%s shows its message above the form', async (code, status, message) => {
    renderRoute('/w/acme/leave/new', {
      session: signedIn,
      handlers: [http.post('/api/v1/leave/requests', () => problem(status, code)), ...handlers()],
    });
    await fill('2026-12-14', '2026-12-16');
    await userEvent.click(screen.getByRole('button', { name: 'Request leave' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('a last day before the first day is refused before sending', async () => {
    let posts = 0;
    renderRoute('/w/acme/leave/new', {
      session: signedIn,
      handlers: handlers({
        onCreate: () => {
          posts += 1;
        },
      }),
    });
    await fill('2026-12-16', '2026-12-14');
    await userEvent.click(screen.getByRole('button', { name: 'Request leave' }));
    expect(await screen.findByText('The last day is before the first day.')).toBeVisible();
    const form = screen.getByRole('form', { name: 'Request leave' });
    expect(within(form).getByLabelText('Last day')).toHaveAttribute('aria-invalid', 'true');
    expect(posts).toBe(0);
  });
});
