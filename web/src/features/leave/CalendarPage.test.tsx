import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { clock } from '@/lib/clock';
import { contractFixture } from '@/test/contracts';
import { acme, employee } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const signedIn = { user: employee, organization: acme };
const departments = (contractFixture('departments') as { items: { id: string; name: string }[] })
  .items;

const calendar = (from: string | null, to: string | null) => ({
  from,
  to,
  items: [
    {
      user: {
        id: 'u1',
        fullName: 'Aiko Sandoval',
        jobTitle: 'Support Technician',
        avatarUrl: null,
      },
      department: { id: 'd1', name: 'IT Services', slug: 'it-services' },
      startDate: '2026-12-11',
      endDate: '2026-12-14',
      halfDay: false,
    },
    {
      user: {
        id: 'u2',
        fullName: 'Tomasz Lamberti',
        jobTitle: 'Head of Patient Services',
        avatarUrl: null,
      },
      department: null,
      startDate: '2026-12-16',
      endDate: '2026-12-16',
      halfDay: true,
    },
  ],
  holidays: [{ id: 'h1', date: '2026-12-21', name: 'Founders Day' }],
});

const recording = (asked: URLSearchParams[]) =>
  http.get('/api/v1/leave/calendar', ({ request }) => {
    const p = new URL(request.url).searchParams;
    asked.push(p);
    return HttpResponse.json(calendar(p.get('from'), p.get('to')));
  });

beforeEach(() => {
  vi.spyOn(clock, 'now').mockReturnValue(new Date(2026, 11, 9, 10, 0));
});

describe('team calendar', () => {
  it('shows 14 days from today with people as rows and weekends and holidays shaded', async () => {
    const asked: URLSearchParams[] = [];
    renderRoute('/w/acme/leave/calendar', { session: signedIn, handlers: [recording(asked)] });
    const table = await screen.findByRole('table', { name: /Who's away/ });
    expect(asked[0]?.get('from')).toBe('2026-12-09');
    expect(asked[0]?.get('to')).toBe('2026-12-22');
    const columns = within(table).getAllByRole('columnheader');
    expect(columns).toHaveLength(15);
    expect(columns[1]).toHaveTextContent('Wed 9 Dec');
    expect(columns[14]).toHaveTextContent('Tue 22 Dec');
    expect(columns[4]).toHaveAttribute('data-closed', 'weekend');
    expect(columns[13]).toHaveAttribute('data-closed', 'holiday');
    expect(columns[13]).toHaveTextContent('Founders Day');

    const aiko = within(table)
      .getByRole('rowheader', { name: /Aiko Sandoval/ })
      .closest('tr')!;
    const cells = within(aiko).getAllByRole('cell');
    expect(cells[2]).toHaveTextContent('Away');
    expect(cells[3]).not.toHaveTextContent('Away');
    expect(cells[5]).toHaveTextContent('Away');
    const tomasz = within(table)
      .getByRole('rowheader', { name: /Tomasz Lamberti/ })
      .closest('tr')!;
    expect(within(tomasz).getAllByRole('cell')[7]).toHaveTextContent('Half day');
    expect(table).not.toHaveTextContent('Annual');
  });

  it('Previous and Next move 14 days', async () => {
    const asked: URLSearchParams[] = [];
    renderRoute('/w/acme/leave/calendar', { session: signedIn, handlers: [recording(asked)] });
    await screen.findByRole('table');
    await userEvent.click(screen.getByRole('button', { name: 'Next 14 days' }));
    await waitFor(() => {
      expect(asked.at(-1)?.get('from')).toBe('2026-12-23');
    });
    expect(asked.at(-1)?.get('to')).toBe('2027-01-05');
    await userEvent.click(screen.getByRole('button', { name: 'Previous 14 days' }));
    await waitFor(() => {
      expect(asked.at(-1)?.get('from')).toBe('2026-12-09');
    });
  });

  it('filters by department', async () => {
    const asked: URLSearchParams[] = [];
    renderRoute('/w/acme/leave/calendar', { session: signedIn, handlers: [recording(asked)] });
    await screen.findByRole('table');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Department' }), 'Nursing');
    const nursing = departments.find((d) => d.name === 'Nursing')!;
    await waitFor(() => {
      expect(asked.at(-1)?.get('departmentId')).toBe(nursing.id);
    });
  });

  it('with no one away it says so', async () => {
    renderRoute('/w/acme/leave/calendar', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/leave/calendar', () =>
          HttpResponse.json({ from: '2026-12-09', to: '2026-12-22', items: [], holidays: [] }),
        ),
      ],
    });
    expect(await screen.findByText('No one is away in these two weeks.')).toBeVisible();
  });

  it('ignores an impossible ?from=2026-02-31 and shows 14 days from today', async () => {
    const asked: URLSearchParams[] = [];
    renderRoute('/w/acme/leave/calendar?from=2026-02-31', {
      session: signedIn,
      handlers: [recording(asked)],
    });
    await screen.findByRole('table', { name: /Who's away/ });
    expect(asked.at(-1)?.get('from')).toBe('2026-12-09');
  });
});
