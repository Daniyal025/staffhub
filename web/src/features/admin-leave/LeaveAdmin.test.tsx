import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { contractFixture } from '@/test/contracts';
import { acme, admin, problem } from '@/test/fixtures';
import { balance, leaveRequest, page } from '@/test/leave';
import { renderRoute } from '@/test/render';

const session = { user: admin, organization: acme };
const nursing = 'ad530830-091e-48d0-8f3c-c20651f1871a';

interface LeaveType {
  id: string;
  name: string;
  defaultDays: number;
  tracksBalance: boolean;
  isPaid: boolean;
  colour: string;
  isActive: boolean;
}
const types = () => (contractFixture('admin-leave-types') as { items: LeaveType[] }).items;
const annual = () => types().find((t) => t.name === 'Annual')!;
const people = () =>
  (contractFixture('admin-users') as { items: { id: string; fullName: string }[] }).items;

describe('leave queue', () => {
  it('the leave queue lists every request with status, person, type, dates and working days, filtered in the URL by status, person, department, type and from/to', async () => {
    const asked: string[] = [];
    const aiko = people().find((p) => p.fullName === 'Aiko Sandoval')!;
    const { router } = renderRoute('/w/acme/admin/leave', {
      session,
      handlers: [
        http.get('/api/v1/admin/leave/requests', ({ request }) => {
          asked.push(new URL(request.url).search);
          return HttpResponse.json(
            page([
              leaveRequest('r1'),
              leaveRequest('r2', {
                status: 'approved',
                user: { id: 'u-li', fullName: 'Li Wei', jobTitle: 'Nurse', avatarUrl: null },
                startDate: '2026-12-21',
                endDate: '2026-12-21',
                halfDay: true,
                workingDays: 0.5,
              }),
            ]),
          );
        }),
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Leave requests' })).toBeVisible();
    const nav = screen.getByRole('navigation', { name: 'Leave admin' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Requests', 'Types', 'Holidays', 'Entitlements']);
    expect(within(nav).getByRole('link', { name: 'Requests' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    const table = await screen.findByRole('table', { name: 'Leave requests' });
    const sam = within(table).getByRole('link', { name: 'Sam Rivera' }).closest('tr')!;
    expect(within(sam).getByText('Pending')).toBeVisible();
    expect(within(sam).getByText('Annual')).toBeVisible();
    expect(within(sam).getByText('Mon 14 Dec to Wed 16 Dec')).toBeVisible();
    expect(within(sam).getByText('3 working days')).toBeVisible();
    const li = within(table).getByRole('link', { name: 'Li Wei' }).closest('tr')!;
    expect(within(li).getByText('Approved')).toBeVisible();
    expect(within(li).getByText('Half a working day')).toBeVisible();

    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Status'), 'pending');
    await waitFor(() => {
      expect(asked.at(-1)).toContain('status=pending');
    });
    await user.selectOptions(await screen.findByLabelText('Person'), 'Aiko Sandoval');
    await waitFor(() => {
      expect(asked.at(-1)).toContain(`userId=${aiko.id}`);
    });
    await user.selectOptions(screen.getByLabelText('Department'), 'Nursing');
    await waitFor(() => {
      expect(asked.at(-1)).toContain(`departmentId=${nursing}`);
    });
    await user.selectOptions(screen.getByLabelText('Type'), 'Annual');
    await waitFor(() => {
      expect(asked.at(-1)).toContain(`leaveTypeId=${annual().id}`);
    });
    await user.type(screen.getByLabelText('From'), '2026-12-01');
    await waitFor(() => {
      expect(asked.at(-1)).toContain('from=2026-12-01');
    });
    await user.type(screen.getByLabelText('To'), '2026-12-31');
    await waitFor(() => {
      expect(asked.at(-1)).toBe(
        `?page=1&pageSize=20&status=pending&userId=${aiko.id}&departmentId=${nursing}&leaveTypeId=${annual().id}&from=2026-12-01&to=2026-12-31`,
      );
    });
    expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toEqual({
      status: 'pending',
      userId: aiko.id,
      departmentId: nursing,
      leaveTypeId: annual().id,
      from: '2026-12-01',
      to: '2026-12-31',
    });
  });

  it('Export CSV downloads the same filters as staffhub-leave.csv', async () => {
    let query = '';
    renderRoute('/w/acme/admin/leave?status=approved&from=2026-12-01', {
      session,
      handlers: [
        http.get('/api/v1/admin/leave/requests', () => HttpResponse.json(page([]))),
        http.get('/api/v1/admin/leave/requests/export.csv', ({ request }) => {
          query = new URL(request.url).search;
          return new HttpResponse('Person\r\n', { headers: { 'Content-Type': 'text/csv' } });
        }),
      ],
    });
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Export CSV' }));
    await waitFor(() => {
      expect(names).toEqual(['staffhub-leave.csv']);
    });
    expect(Object.fromEntries(new URLSearchParams(query))).toEqual({
      status: 'approved',
      from: '2026-12-01',
    });
  });

  it('a request row links to /leave/requests/:id, where the approve/reject from Plan 09 applies', async () => {
    const { router } = renderRoute('/w/acme/admin/leave', {
      session,
      handlers: [
        http.get('/api/v1/admin/leave/requests', () =>
          HttpResponse.json(page([leaveRequest('r1', { canDecide: true })])),
        ),
        http.get('/api/v1/leave/requests/:id', () =>
          HttpResponse.json(leaveRequest('r1', { canDecide: true })),
        ),
      ],
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('link', { name: 'Sam Rivera' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/leave/requests/r1');
    });
    expect(await screen.findByRole('button', { name: 'Approve' })).toBeVisible();
  });
});

describe('leave types', () => {
  function serveTypes(list: LeaveType[], log: string[] = []) {
    return [
      http.get('/api/v1/admin/leave/types', () => HttpResponse.json({ items: list })),
      http.post('/api/v1/admin/leave/types', async ({ request }) => {
        const body = (await request.json()) as Partial<LeaveType>;
        log.push(`POST ${JSON.stringify(body)}`);
        const created = {
          id: 'e0000000-0000-4000-8000-000000000001',
          defaultDays: 0,
          tracksBalance: true,
          isPaid: true,
          colour: '#2563EB',
          isActive: true,
          name: '',
          ...body,
        };
        list.push(created);
        return HttpResponse.json(created, { status: 201 });
      }),
      http.patch('/api/v1/admin/leave/types/:id', async ({ request, params }) => {
        const body = (await request.json()) as Partial<LeaveType>;
        const type = list.find((t) => t.id === params.id)!;
        log.push(`PATCH ${type.name} ${JSON.stringify(body)}`);
        Object.assign(type, body);
        return HttpResponse.json(type);
      }),
    ];
  }

  it('types: create, edit (name, default days, tracks balance, paid, colour), deactivate', async () => {
    const list = types();
    const log: string[] = [];
    renderRoute('/w/acme/admin/leave/types', { session, handlers: serveTypes(list, log) });
    expect(await screen.findByRole('heading', { level: 1, name: 'Leave types' })).toBeVisible();
    const table = await screen.findByRole('table', { name: 'Leave types' });
    const unpaid = within(table).getByText('Unpaid').closest('tr')!;
    expect(within(unpaid).getByText('Not tracked')).toBeVisible();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'New leave type' }));
    const create = await screen.findByRole('dialog', { name: 'New leave type' });
    await user.type(within(create).getByLabelText('Name'), 'Parental');
    const days = within(create).getByLabelText('Days a year');
    await user.clear(days);
    await user.type(days, '30');
    await user.click(within(create).getByLabelText('Purple'));
    await user.click(within(create).getByRole('button', { name: 'Create leave type' }));
    expect(await within(table).findByText('Parental')).toBeVisible();
    expect(log).toEqual([
      `POST ${JSON.stringify({ name: 'Parental', defaultDays: 30, tracksBalance: true, isPaid: true, colour: '#9333EA' })}`,
    ]);

    await user.click(within(table).getByRole('button', { name: 'Edit Casual' }));
    const edit = await screen.findByRole('dialog', { name: 'Edit Casual' });
    const name = within(edit).getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Casual leave');
    const editDays = within(edit).getByLabelText('Days a year');
    await user.clear(editDays);
    await user.type(editDays, '7');
    await user.click(within(edit).getByLabelText('Count requests against a yearly balance'));
    await user.click(within(edit).getByLabelText('Paid leave'));
    await user.click(within(edit).getByLabelText('Amber'));
    await user.click(within(edit).getByRole('button', { name: 'Save changes' }));
    expect(await within(table).findByText('Casual leave')).toBeVisible();
    expect(log.at(-1)).toBe(
      `PATCH Casual ${JSON.stringify({ name: 'Casual leave', defaultDays: 7, tracksBalance: false, isPaid: false, colour: '#D97706' })}`,
    );

    await user.click(within(table).getByRole('button', { name: 'Deactivate Study' }));
    await waitFor(() => {
      expect(log.at(-1)).toBe(`PATCH Study ${JSON.stringify({ isActive: false })}`);
    });
    const study = within(table).getByText('Study').closest('tr')!;
    expect(await within(study).findByText('Inactive')).toBeVisible();
    expect(within(study).getByRole('button', { name: 'Reactivate Study' })).toBeVisible();
  });

  it('LEAVE_TYPE_EXISTS and LEAVE_TYPE_IN_USE show their messages', async () => {
    renderRoute('/w/acme/admin/leave/types', {
      session,
      handlers: [
        http.post('/api/v1/admin/leave/types', () =>
          problem(409, 'LEAVE_TYPE_EXISTS', {
            detail: 'A leave type with this name already exists',
          }),
        ),
        http.delete('/api/v1/admin/leave/types/:id', () =>
          problem(409, 'LEAVE_TYPE_IN_USE', {
            detail: 'This leave type has requests; deactivate it instead of deleting it',
          }),
        ),
        ...serveTypes(types()),
      ],
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'New leave type' }));
    const create = await screen.findByRole('dialog', { name: 'New leave type' });
    await user.type(within(create).getByLabelText('Name'), 'Annual');
    await user.click(within(create).getByRole('button', { name: 'Create leave type' }));
    expect(
      await within(create).findByText('A leave type with this name already exists'),
    ).toBeVisible();
    await user.click(within(create).getByRole('button', { name: 'Close' }));

    await user.click(screen.getByRole('button', { name: 'Delete Annual' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete Annual?' });
    await user.click(within(confirm).getByRole('button', { name: 'Delete leave type' }));
    expect(
      await within(confirm).findByText(
        'This leave type has requests; deactivate it instead of deleting it',
      ),
    ).toBeVisible();
  });
});

describe('public holidays', () => {
  it('holidays for a chosen year: add, edit, delete (confirm); HOLIDAY_EXISTS shows its message', async () => {
    const holidays = [
      { id: 'f0000000-0000-4000-8000-000000000001', date: '2026-12-25', name: 'Christmas Day' },
    ];
    const asked: string[] = [];
    const log: string[] = [];
    let posts = 0;
    const { router } = renderRoute('/w/acme/admin/leave/holidays?year=2026', {
      session,
      handlers: [
        http.get('/api/v1/admin/leave/holidays', ({ request }) => {
          const year = new URL(request.url).searchParams.get('year') ?? '';
          asked.push(year);
          return HttpResponse.json({ items: holidays.filter((h) => h.date.startsWith(year)) });
        }),
        http.post('/api/v1/admin/leave/holidays', async ({ request }) => {
          posts += 1;
          const body = (await request.json()) as { date: string; name: string };
          if (posts === 1) {
            return problem(409, 'HOLIDAY_EXISTS', {
              detail: 'There is already a holiday on this date',
            });
          }
          log.push(`POST ${JSON.stringify(body)}`);
          const created = { id: 'f0000000-0000-4000-8000-000000000002', ...body };
          holidays.push(created);
          return HttpResponse.json(created, { status: 201 });
        }),
        http.patch('/api/v1/admin/leave/holidays/:id', async ({ request, params }) => {
          const body = (await request.json()) as { name?: string; date?: string };
          log.push(`PATCH ${JSON.stringify(body)}`);
          Object.assign(
            holidays.find((h) => h.id === params.id)!,
            body,
          );
          return HttpResponse.json(holidays.find((h) => h.id === params.id));
        }),
        http.delete('/api/v1/admin/leave/holidays/:id', ({ params }) => {
          log.push('DELETE');
          holidays.splice(
            holidays.findIndex((h) => h.id === params.id),
            1,
          );
          return new HttpResponse(null, { status: 204 });
        }),
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Public holidays' })).toBeVisible();
    const table = await screen.findByRole('table', { name: 'Public holidays in 2026' });
    expect(within(table).getByText('Christmas Day')).toBeVisible();
    expect(within(table).getByText('Fri 25 Dec 2026')).toBeVisible();

    const user = userEvent.setup();
    const add = screen.getByRole('form', { name: 'Add a holiday' });
    await user.type(within(add).getByLabelText('Date'), '2026-12-26');
    await user.type(within(add).getByLabelText('Name'), 'Boxing Day');
    await user.click(within(add).getByRole('button', { name: 'Add holiday' }));
    expect(await within(add).findByText('There is already a holiday on this date')).toBeVisible();
    await user.click(within(add).getByRole('button', { name: 'Add holiday' }));
    expect(await within(table).findByText('Boxing Day')).toBeVisible();
    expect(log).toEqual([`POST ${JSON.stringify({ date: '2026-12-26', name: 'Boxing Day' })}`]);

    await user.click(within(table).getByRole('button', { name: 'Edit Boxing Day' }));
    const edit = await screen.findByRole('dialog', { name: 'Edit Boxing Day' });
    const name = within(edit).getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'St Stephen’s Day');
    await user.click(within(edit).getByRole('button', { name: 'Save changes' }));
    expect(await within(table).findByText('St Stephen’s Day')).toBeVisible();
    expect(log.at(-1)).toBe(`PATCH ${JSON.stringify({ name: 'St Stephen’s Day' })}`);

    await user.click(within(table).getByRole('button', { name: 'Delete Christmas Day' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete Christmas Day?' });
    await user.click(within(confirm).getByRole('button', { name: 'Delete holiday' }));
    await waitFor(() => {
      expect(within(table).queryByText('Christmas Day')).toBeNull();
    });

    await user.selectOptions(screen.getByLabelText('Year'), '2027');
    await waitFor(() => {
      expect(new URLSearchParams(router.state.location.search).get('year')).toBe('2027');
    });
    await waitFor(() => {
      expect(asked.at(-1)).toBe('2027');
    });
    expect(await screen.findByText('No public holidays in 2027 yet.')).toBeVisible();
  });
});

describe('entitlements', () => {
  it("entitlements: pick a person and year, see their balances, set days per type (PUT), remove one; the person's balance updates without a reload", async () => {
    const aiko = people().find((p) => p.fullName === 'Aiko Sandoval')!;
    const typeList = types();
    const annualType = typeList.find((t) => t.name === 'Annual')!;
    const sick = typeList.find((t) => t.name === 'Sick')!;
    const entitled: Record<string, number> = { [annualType.id]: 20, [sick.id]: 12 };
    const overrides = [
      {
        id: 'e1000000-0000-4000-8000-000000000001',
        user: { id: aiko.id, fullName: aiko.fullName, jobTitle: 'Support', avatarUrl: null },
        leaveType: { id: sick.id, name: 'Sick', colour: sick.colour, isPaid: true },
        year: 2026,
        days: 12,
      },
    ];
    const log: string[] = [];
    const { router } = renderRoute('/w/acme/admin/leave/entitlements?year=2026', {
      session,
      handlers: [
        http.get('/api/v1/admin/leave/balances', ({ request }) => {
          const params = new URL(request.url).searchParams;
          log.push(`balances ${params.get('userId') ?? ''} ${params.get('year') ?? ''}`);
          return HttpResponse.json({
            year: 2026,
            items: [
              balance(annualType.id, 'Annual', {
                entitled: entitled[annualType.id]!,
                approved: 3,
                pending: 1,
                available: entitled[annualType.id]! - 4,
              }),
              balance(sick.id, 'Sick', {
                entitled: entitled[sick.id]!,
                approved: 0,
                pending: 0,
                available: entitled[sick.id]!,
              }),
            ],
          });
        }),
        http.get('/api/v1/admin/leave/entitlements', () =>
          HttpResponse.json(page(overrides.filter((o) => o.days >= 0))),
        ),
        http.put('/api/v1/admin/leave/entitlements', async ({ request }) => {
          const body = (await request.json()) as { leaveTypeId: string; days: number };
          log.push(`PUT ${JSON.stringify(body)}`);
          entitled[body.leaveTypeId] = body.days;
          return HttpResponse.json({ ...overrides[0], id: 'e2', days: body.days });
        }),
        http.delete('/api/v1/admin/leave/entitlements/:id', () => {
          log.push('DELETE');
          entitled[sick.id] = sick.defaultDays;
          overrides.length = 0;
          return new HttpResponse(null, { status: 204 });
        }),
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Entitlements' })).toBeVisible();
    expect(screen.getByText('Choose a person to see their balances.')).toBeVisible();
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText('Person'), 'Aiko Sandoval');
    await waitFor(() => {
      expect(new URLSearchParams(router.state.location.search).get('userId')).toBe(aiko.id);
    });
    const table = await screen.findByRole('table', { name: 'Balances for Aiko Sandoval in 2026' });
    const annualRow = within(table).getByText('Annual').closest('tr')!;
    expect(within(annualRow).getByText('20')).toBeVisible();
    expect(within(annualRow).getByText('16')).toBeVisible();
    expect(log).toContain(`balances ${aiko.id} 2026`);

    const days = within(annualRow).getByLabelText('Days of Annual leave in 2026');
    await user.clear(days);
    await user.type(days, '25');
    await user.click(within(annualRow).getByRole('button', { name: 'Set Annual' }));
    await waitFor(() => {
      expect(within(annualRow).getByText('21')).toBeVisible();
    });
    expect(log).toContain(
      `PUT ${JSON.stringify({ userId: aiko.id, leaveTypeId: annualType.id, year: 2026, days: 25 })}`,
    );

    const sickRow = within(table).getByText('Sick').closest('tr')!;
    expect(within(sickRow).getByText('Set for this person')).toBeVisible();
    await user.click(within(sickRow).getByRole('button', { name: 'Use the default for Sick' }));
    await waitFor(() => {
      expect(log).toContain('DELETE');
    });
    await waitFor(() => {
      expect(within(sickRow).getAllByText('10').length).toBeGreaterThan(0);
    });
    expect(within(sickRow).queryByText('Set for this person')).toBeNull();
  });
});
