import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { contractFixture } from '@/test/contracts';
import { acme, admin, employee, problem } from '@/test/fixtures';
import { people, ticket } from '@/test/helpdesk';
import { renderRoute } from '@/test/render';

const asAdmin = { user: admin, organization: acme };
const asEmployee = { user: employee, organization: acme };

interface Category {
  id: string;
  name: string;
  position: number;
  isActive: boolean;
  createdAt: string;
}
const category = (id: string, name: string, position: number, isActive = true): Category => ({
  id,
  name,
  position,
  isActive,
  createdAt: '2026-11-01T09:00:00.000Z',
});
const CAT_IT = 'c1000000-0000-4000-8000-000000000001';
const CAT_FAC = 'c1000000-0000-4000-8000-000000000002';
const CAT_HR = 'c1000000-0000-4000-8000-000000000003';
const categories = () => [
  category(CAT_IT, 'IT', 0),
  category(CAT_FAC, 'Facilities', 1),
  category(CAT_HR, 'HR', 2),
];

const person = (id: string, fullName: string, role: string) => ({
  ...(contractFixture('admin-users') as { items: object[] }).items[0],
  id,
  fullName,
  role,
});
const PRIYA = 'a1000000-0000-4000-8000-000000000002';
const OLIVIA = 'a1000000-0000-4000-8000-000000000003';

/** The API filters by role (employee or admin only); the owner comes back in the unfiltered list. */
const userHandler = http.get('/api/v1/admin/users', ({ request }) => {
  const role = new URL(request.url).searchParams.get('role');
  const everyone = [
    person(admin.id, 'Morgan Lee', 'admin'),
    person(PRIYA, 'Priya Shah', 'admin'),
    person(OLIVIA, 'Olivia Owner', 'owner'),
    person('e1', 'Sam Rivera', 'employee'),
  ];
  const items = role ? everyone.filter((p) => p.role === role) : everyone;
  return HttpResponse.json({ items, page: 1, pageSize: 100, total: items.length });
});

/** Like the API: ordered by position, ties by name. */
const categoryHandler = (list: Category[]) =>
  http.get('/api/v1/admin/helpdesk/categories', () =>
    HttpResponse.json({
      items: [...list].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name)),
    }),
  );

describe('ticket queue', () => {
  it('the queue filters by status, priority, category, assignee, Unassigned and Overdue, and searches, all in the URL', async () => {
    const asked: string[] = [];
    const queue = contractFixture('admin-helpdesk-queue');
    const { router } = renderRoute('/w/acme/admin/helpdesk', {
      session: asAdmin,
      handlers: [
        userHandler,
        categoryHandler(categories()),
        http.get('/api/v1/admin/helpdesk/tickets', ({ request }) => {
          asked.push(new URL(request.url).search);
          return HttpResponse.json(queue as object);
        }),
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Ticket queue' })).toBeVisible();
    const nav = screen.getByRole('navigation', { name: 'Helpdesk admin' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Queue', 'Categories']);

    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Status'), 'in_progress');
    await waitFor(() => {
      expect(asked.at(-1)).toContain('status=in_progress');
    });
    await user.selectOptions(screen.getByLabelText('Priority'), 'high');
    await waitFor(() => {
      expect(asked.at(-1)).toContain('priority=high');
    });
    await user.selectOptions(await screen.findByLabelText('Category'), 'Facilities');
    await waitFor(() => {
      expect(asked.at(-1)).toContain(`categoryId=${CAT_FAC}`);
    });
    const assignee = screen.getByLabelText('Assignee');
    await waitFor(() => {
      expect(
        within(assignee)
          .getAllByRole('option')
          .map((o) => o.textContent),
      ).toEqual(['Anyone', 'Morgan Lee', 'Olivia Owner', 'Priya Shah']);
    });
    await user.selectOptions(assignee, 'Priya Shah');
    await waitFor(() => {
      expect(asked.at(-1)).toContain(`assigneeId=${PRIYA}`);
    });
    await user.click(screen.getByLabelText('Unassigned only'));
    await waitFor(() => {
      expect(asked.at(-1)).toContain('unassigned=true');
    });
    expect(asked.at(-1)).not.toContain('assigneeId');
    expect(screen.getByLabelText('Assignee')).toBeDisabled();
    await user.click(screen.getByLabelText('Overdue only'));
    await waitFor(() => {
      expect(asked.at(-1)).toContain('overdue=true');
    });
    await user.type(screen.getByLabelText('Search tickets'), 'printer');
    await waitFor(() => {
      expect(asked.at(-1)).toBe(
        `?page=1&pageSize=20&status=in_progress&priority=high&categoryId=${CAT_FAC}&unassigned=true&overdue=true&q=printer`,
      );
    });
    expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toEqual({
      status: 'in_progress',
      priority: 'high',
      categoryId: CAT_FAC,
      unassigned: 'true',
      overdue: 'true',
      q: 'printer',
    });
  });

  it('each row shows reference, subject, requester, status, priority, overdue chip and assignee', async () => {
    const queue = contractFixture('admin-helpdesk-queue') as {
      items: { id: string; reference: string; subject: string; requester: { fullName: string } }[];
    };
    renderRoute('/w/acme/admin/helpdesk', {
      session: asAdmin,
      handlers: [userHandler, categoryHandler(categories())],
    });
    const table = await screen.findByRole('table', { name: 'Tickets' });
    const first = queue.items[0]!;
    const link = within(table).getByRole('link', { name: first.reference });
    expect(link).toHaveAttribute('href', `/w/acme/helpdesk/tickets/${first.id}`);
    const row = link.closest('tr')!;
    expect(within(row).getByText(first.subject)).toBeVisible();
    expect(within(row).getByText(first.requester.fullName)).toBeVisible();
    expect(within(row).getByText('Open')).toBeVisible();
    expect(within(row).getByText('Low')).toBeVisible();
    expect(within(row).getByText('Overdue')).toBeVisible();
    expect(within(row).getByText('Unassigned')).toBeVisible();
    const second = within(table)
      .getByRole('link', { name: queue.items[1]!.reference })
      .closest('tr')!;
    expect(within(second).getByText('Alex Morgan')).toBeVisible();
  });
});

describe('ticket admin panel', () => {
  function serveTicket(overrides: Record<string, unknown> = {}) {
    const state = ticket('t1', {
      canManage: true,
      assignee: null,
      category: { id: CAT_IT, name: 'IT' },
      ...overrides,
    }) as Omit<ReturnType<typeof ticket>, 'assignee' | 'category'> & {
      assignee: unknown;
      category: unknown;
    };
    const events: object[] = [
      {
        id: 'ev1',
        type: 'created',
        actor: people.sam,
        from: null,
        to: 'medium',
        createdAt: '2026-12-08T10:00:00.000Z',
      },
    ];
    const patches: unknown[] = [];
    const names: Record<string, string> = { [admin.id]: 'Morgan Lee', [PRIYA]: 'Priya Shah' };
    return {
      patches,
      handlers: [
        userHandler,
        categoryHandler(categories()),
        http.get('/api/v1/helpdesk/tickets/:id', () => HttpResponse.json(state)),
        http.get('/api/v1/helpdesk/tickets/:id/comments', () => HttpResponse.json({ items: [] })),
        http.get('/api/v1/helpdesk/tickets/:id/attachments', () =>
          HttpResponse.json({ items: [] }),
        ),
        http.get('/api/v1/helpdesk/tickets/:id/events', () => HttpResponse.json({ items: events })),
        http.patch('/api/v1/admin/helpdesk/tickets/:id', async ({ request }) => {
          const body = (await request.json()) as Record<string, string | null>;
          patches.push(body);
          const at = '2026-12-09T09:00:00.000Z';
          const actor = { id: admin.id, fullName: 'Morgan Lee', jobTitle: '', avatarUrl: null };
          if (body.status) {
            events.push({
              id: `ev${events.length + 1}`,
              type: 'status_changed',
              actor,
              from: state.status,
              to: body.status,
              createdAt: at,
            });
            state.status = body.status;
          }
          if (body.priority) state.priority = body.priority;
          if (body.categoryId) {
            state.category = {
              id: body.categoryId,
              name: categories().find((c) => c.id === body.categoryId)!.name,
            };
          }
          if ('assigneeId' in body) {
            state.assignee = body.assigneeId
              ? {
                  id: body.assigneeId,
                  fullName: names[body.assigneeId]!,
                  jobTitle: '',
                  avatarUrl: null,
                }
              : null;
          }
          return HttpResponse.json(state);
        }),
      ],
    };
  }

  it('on a ticket an admin changes status, priority, category and assignee (Assign to me, or anyone admin); the timeline and the queue update without a reload', async () => {
    const server = serveTicket();
    const { queryClient } = renderRoute('/w/acme/helpdesk/tickets/t1', {
      session: asAdmin,
      handlers: server.handlers,
    });
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const panel = await screen.findByRole('region', { name: 'Manage this ticket' });
    const user = userEvent.setup();

    await user.selectOptions(within(panel).getByLabelText('Status'), 'in_progress');
    await user.click(screen.getByRole('tab', { name: 'Timeline' }));
    expect(
      await screen.findByText('Morgan Lee changed the status from Open to In progress'),
    ).toBeVisible();

    await user.selectOptions(within(panel).getByLabelText('Priority'), 'high');
    await waitFor(() => {
      expect(within(panel).getByLabelText('Priority')).toHaveValue('high');
    });
    await user.selectOptions(await within(panel).findByLabelText('Category'), 'Facilities');
    await waitFor(() => {
      expect(within(panel).getByLabelText('Category')).toHaveValue(CAT_FAC);
    });
    await user.click(within(panel).getByRole('button', { name: 'Assign to me' }));
    expect(await screen.findByText('Assigned to Morgan Lee')).toBeVisible();
    expect(within(panel).queryByRole('button', { name: 'Assign to me' })).toBeNull();
    const assignee = within(panel).getByLabelText('Assignee');
    expect(
      within(assignee)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Unassigned', 'Morgan Lee', 'Olivia Owner', 'Priya Shah']);
    await user.selectOptions(assignee, 'Priya Shah');
    expect(await screen.findByText('Assigned to Priya Shah')).toBeVisible();

    expect(server.patches).toEqual([
      { status: 'in_progress' },
      { priority: 'high' },
      { categoryId: CAT_FAC },
      { assigneeId: admin.id },
      { assigneeId: PRIYA },
    ]);
    const keys = invalidate.mock.calls.map(([f]) => JSON.stringify(f?.queryKey));
    expect(keys).toEqual(
      expect.arrayContaining([
        '["ticket","t1"]',
        '["tickets"]',
        '["admin","tickets"]',
        '["dashboard"]',
        '["admin","dashboard"]',
      ]),
    );
  });

  it('an employee viewing their own ticket sees no admin panel', async () => {
    const server = serveTicket({ canManage: false });
    renderRoute('/w/acme/helpdesk/tickets/t1', { session: asEmployee, handlers: server.handlers });
    expect(await screen.findByRole('heading', { level: 1 })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Manage this ticket' })).toBeNull();
  });

  it('TICKET_INVALID_TRANSITION shows its message and the select returns to the saved value', async () => {
    const server = serveTicket();
    renderRoute('/w/acme/helpdesk/tickets/t1', {
      session: asAdmin,
      handlers: [
        http.patch('/api/v1/admin/helpdesk/tickets/:id', () =>
          problem(409, 'TICKET_INVALID_TRANSITION', {
            detail: 'A Open ticket cannot become Closed',
          }),
        ),
        ...server.handlers,
      ],
    });
    const panel = await screen.findByRole('region', { name: 'Manage this ticket' });
    const user = userEvent.setup();
    const status = within(panel).getByLabelText('Status');
    await user.selectOptions(status, 'closed');
    expect(await within(panel).findByText('A Open ticket cannot become Closed')).toBeVisible();
    expect(status).toHaveValue('open');
  });
});

describe('helpdesk categories', () => {
  it('categories: add, rename, move up/down, deactivate; TICKET_CATEGORY_EXISTS and TICKET_CATEGORY_IN_USE show their messages', async () => {
    const list = categories();
    const log: string[] = [];
    let posts = 0;
    renderRoute('/w/acme/admin/helpdesk/categories', {
      session: asAdmin,
      handlers: [
        categoryHandler(list),
        http.post('/api/v1/admin/helpdesk/categories', async ({ request }) => {
          posts += 1;
          if (posts === 1) {
            return problem(409, 'TICKET_CATEGORY_EXISTS', {
              detail: 'A helpdesk category with this name already exists',
            });
          }
          const body = (await request.json()) as { name: string };
          log.push(`POST ${JSON.stringify(body)}`);
          const created = category('c1000000-0000-4000-8000-000000000004', body.name, 3);
          list.push(created);
          return HttpResponse.json(created, { status: 201 });
        }),
        http.patch('/api/v1/admin/helpdesk/categories/:id', async ({ request, params }) => {
          const body = (await request.json()) as Partial<Category>;
          const found = list.find((c) => c.id === params.id)!;
          log.push(`PATCH ${found.name} ${JSON.stringify(body)}`);
          Object.assign(found, body);
          return HttpResponse.json(found);
        }),
        http.delete('/api/v1/admin/helpdesk/categories/:id', () =>
          problem(409, 'TICKET_CATEGORY_IN_USE', {
            detail: 'This category has tickets; deactivate it instead of deleting it',
          }),
        ),
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Categories' })).toBeVisible();
    const order = () =>
      within(screen.getByRole('list', { name: 'Categories in order' }))
        .getAllByRole('listitem')
        .map((item) => item.querySelector('strong')?.textContent ?? '');
    await screen.findByRole('list', { name: 'Categories in order' });
    expect(order()).toEqual(['IT', 'Facilities', 'HR']);
    const user = userEvent.setup();

    const add = screen.getByRole('form', { name: 'Add a category' });
    await user.type(within(add).getByLabelText('Name'), 'Payroll');
    await user.click(within(add).getByRole('button', { name: 'Add category' }));
    expect(
      await within(add).findByText('A helpdesk category with this name already exists'),
    ).toBeVisible();
    await user.click(within(add).getByRole('button', { name: 'Add category' }));
    await waitFor(() => {
      expect(order()).toEqual(['IT', 'Facilities', 'HR', 'Payroll']);
    });
    expect(log).toEqual([`POST ${JSON.stringify({ name: 'Payroll' })}`]);

    await user.click(screen.getByRole('button', { name: 'Rename IT' }));
    const rename = await screen.findByRole('dialog', { name: 'Rename IT' });
    const name = within(rename).getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'IT support');
    await user.click(within(rename).getByRole('button', { name: 'Save name' }));
    await waitFor(() => {
      expect(order()).toEqual(['IT support', 'Facilities', 'HR', 'Payroll']);
    });

    log.length = 0;
    await user.click(screen.getByRole('button', { name: 'Move Facilities up' }));
    await waitFor(() => {
      expect(order()).toEqual(['Facilities', 'IT support', 'HR', 'Payroll']);
    });
    expect(log).toEqual([
      `PATCH Facilities ${JSON.stringify({ position: 0 })}`,
      `PATCH IT support ${JSON.stringify({ position: 1 })}`,
    ]);

    await user.click(screen.getByRole('button', { name: 'Deactivate HR' }));
    await waitFor(() => {
      expect(log.at(-1)).toBe(`PATCH HR ${JSON.stringify({ isActive: false })}`);
    });
    expect(await screen.findByRole('button', { name: 'Reactivate HR' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Delete Facilities' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete Facilities?' });
    await user.click(within(confirm).getByRole('button', { name: 'Delete category' }));
    expect(
      await within(confirm).findByText(
        'This category has tickets; deactivate it instead of deleting it',
      ),
    ).toBeVisible();
  });
});
