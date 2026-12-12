import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { clock } from '@/lib/clock';
import { acme, employee, problem } from '@/test/fixtures';
import { ticket } from '@/test/helpdesk';
import { page } from '@/test/leave';
import { renderRoute } from '@/test/render';

const signedIn = { user: employee, organization: acme };

beforeEach(() => {
  vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-12-09T10:00:00.000Z'));
});

describe('my tickets', () => {
  it('shows reference, subject, status, priority and due time, filterable by status', async () => {
    const asked: URLSearchParams[] = [];
    renderRoute('/w/acme/helpdesk', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/helpdesk/tickets', ({ request }) => {
          asked.push(new URL(request.url).searchParams);
          return HttpResponse.json(
            page([
              ticket('t1', { status: 'in_progress', priority: 'high' }),
              ticket('t2', {
                reference: 'HD-1009',
                subject: 'Broken chair',
                status: 'resolved',
                priority: 'low',
              }),
            ]),
          );
        }),
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Helpdesk' })).toBeVisible();
    const rows = await screen.findAllByRole('row');
    expect(rows[1]).toHaveTextContent('HD-1017');
    expect(within(rows[1]!).getByRole('link', { name: /Cannot sign in/ })).toHaveAttribute(
      'href',
      '/w/acme/helpdesk/tickets/t1',
    );
    expect(rows[1]).toHaveTextContent('In progress');
    expect(rows[1]).toHaveTextContent('High');
    expect(rows[1]).toHaveTextContent('Due in 2 days');
    expect(rows[2]).toHaveTextContent('Resolved');
    expect(rows[2]).toHaveTextContent('Low');

    await userEvent.click(screen.getByRole('link', { name: 'Resolved' }));
    await waitFor(() => {
      expect(asked.at(-1)?.get('status')).toBe('resolved');
    });
    expect(screen.getByRole('link', { name: 'Resolved' })).toHaveAttribute('aria-current', 'page');
  });

  it('an overdue open ticket shows "Overdue" with an alert icon', async () => {
    renderRoute('/w/acme/helpdesk', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/helpdesk/tickets', () =>
          HttpResponse.json(
            page([ticket('t1', { isOverdue: true, dueAt: '2026-12-08T10:00:00.000Z' })]),
          ),
        ),
      ],
    });
    const row = (await screen.findAllByRole('row'))[1]!;
    const overdue = within(row).getByText('Overdue');
    expect(overdue.querySelector('svg')).not.toBeNull();
  });

  it('no tickets: "You haven\'t raised any tickets." with a Raise ticket button', async () => {
    renderRoute('/w/acme/helpdesk', {
      session: signedIn,
      handlers: [http.get('/api/v1/helpdesk/tickets', () => HttpResponse.json(page([])))],
    });
    expect(await screen.findByText("You haven't raised any tickets.")).toBeVisible();
    const links = screen.getAllByRole('link', { name: 'Raise ticket' });
    expect(links.at(-1)).toHaveAttribute('href', '/w/acme/helpdesk/new');
  });

  it('Next page asks for page 2 and keeps it in the URL', async () => {
    const asked: (string | null)[] = [];
    const { router } = renderRoute('/w/acme/helpdesk', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/helpdesk/tickets', ({ request }) => {
          asked.push(new URL(request.url).searchParams.get('page'));
          return HttpResponse.json(page([ticket('t1')], 45));
        }),
      ],
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Next page' }));
    await waitFor(() => {
      expect(asked.at(-1)).toBe('2');
    });
    expect(router.state.location.search).toBe('?page=2');
  });

  it('a failed load shows the error state', async () => {
    renderRoute('/w/acme/helpdesk', {
      session: signedIn,
      handlers: [http.get('/api/v1/helpdesk/tickets', () => problem(500, 'INTERNAL'))],
    });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeVisible();
  });
});
