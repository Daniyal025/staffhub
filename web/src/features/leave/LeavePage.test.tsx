import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { clock } from '@/lib/clock';
import { acme, employee } from '@/test/fixtures';
import { balance, leaveRequest, page } from '@/test/leave';
import { renderRoute } from '@/test/render';

const signedIn = { user: employee, organization: acme };

beforeEach(() => {
  vi.spyOn(clock, 'now').mockReturnValue(new Date(2026, 11, 9, 10, 0));
});

describe('leave page', () => {
  it("shows this year's balances and your requests, newest first, with a year switch", async () => {
    const asked: URLSearchParams[] = [];
    renderRoute('/w/acme/leave', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/leave/balances', ({ request }) => {
          const year = Number(new URL(request.url).searchParams.get('year'));
          return HttpResponse.json({
            year,
            items: [
              balance('lt-annual', 'Annual', {
                entitled: 20,
                approved: 3,
                pending: 2,
                available: 15,
              }),
              balance(
                'lt-unpaid',
                'Unpaid',
                { entitled: 0, approved: 1, pending: 0, available: null },
                false,
              ),
            ],
          });
        }),
        http.get('/api/v1/leave/requests', ({ request }) => {
          asked.push(new URL(request.url).searchParams);
          return HttpResponse.json(
            page([
              leaveRequest('r2', { startDate: '2026-12-21', endDate: '2026-12-23' }),
              leaveRequest('r1', {
                startDate: '2026-11-02',
                endDate: '2026-11-02',
                workingDays: 1,
                status: 'approved',
              }),
            ]),
          );
        }),
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Leave' })).toBeVisible();
    const balances = await screen.findByRole('region', { name: 'Balances for 2026' });
    expect(await within(balances).findByText('15 of 20 days available')).toBeVisible();
    expect(within(balances).getByText('2 days pending')).toBeVisible();
    expect(within(balances).getByText('1 day taken')).toBeVisible();

    const requests = screen.getByRole('region', { name: 'Your requests' });
    const rows = await within(requests).findAllByRole('row');
    expect(rows[1]).toHaveTextContent('Mon 21 Dec to Wed 23 Dec');
    expect(rows[1]).toHaveTextContent('Pending');
    expect(rows[2]).toHaveTextContent('Mon 2 Nov');
    expect(rows[2]).toHaveTextContent('Approved');
    expect(within(rows[1]!).getByRole('link', { name: /Mon 21 Dec/ })).toHaveAttribute(
      'href',
      '/w/acme/leave/requests/r2',
    );
    expect(asked.at(-1)?.get('year')).toBe('2026');

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Year' }), '2025');
    expect(await screen.findByRole('region', { name: 'Balances for 2025' })).toBeVisible();
    await waitFor(() => {
      expect(asked.at(-1)?.get('year')).toBe('2025');
    });
  });

  it('no requests: "You haven\'t requested any leave this year." with a Request leave button', async () => {
    renderRoute('/w/acme/leave', {
      session: signedIn,
      handlers: [http.get('/api/v1/leave/requests', () => HttpResponse.json(page([])))],
    });
    const requests = await screen.findByRole('region', { name: 'Your requests' });
    expect(
      await within(requests).findByText("You haven't requested any leave this year."),
    ).toBeVisible();
    expect(within(requests).getByRole('link', { name: 'Request leave' })).toHaveAttribute(
      'href',
      '/w/acme/leave/new',
    );
  });
});
