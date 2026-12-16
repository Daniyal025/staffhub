import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { clock } from '@/lib/clock';
import { acme, admin, employee, problem } from '@/test/fixtures';
import { comment, people, ticket } from '@/test/helpdesk';
import { renderRoute } from '@/test/render';

const asEmployee = { user: employee, organization: acme };
const asAdmin = { user: admin, organization: acme };

interface Options {
  ticket?: Record<string, unknown>;
  comments?: ReturnType<typeof comment>[];
  onComment?: (body: unknown) => Response | undefined;
}

const ticketServer = (options: Options = {}) => {
  const comments = [...(options.comments ?? [comment('c1', 'Thanks for reporting this.')])];
  let posts = 0;
  return {
    posts: () => posts,
    handlers: [
      http.get('/api/v1/helpdesk/tickets/:id', () =>
        HttpResponse.json(ticket('t1', options.ticket ?? {})),
      ),
      http.get('/api/v1/helpdesk/tickets/:id/comments', () =>
        HttpResponse.json({ items: comments }),
      ),
      http.get('/api/v1/helpdesk/tickets/:id/attachments', () => HttpResponse.json({ items: [] })),
      http.post('/api/v1/helpdesk/tickets/:id/comments', async ({ request }) => {
        posts += 1;
        const body = (await request.json()) as { body: string; isInternal?: boolean };
        const answer = options.onComment?.(body);
        if (answer) return answer;
        await new Promise((resolve) => setTimeout(resolve, 50));
        const created = comment(`c${comments.length + 1}`, body.body, {
          author: people.sam,
          isInternal: body.isInternal ?? false,
          createdAt: '2026-12-09T09:00:00.000Z',
        });
        comments.push(created);
        return HttpResponse.json(created, { status: 201 });
      }),
    ],
  };
};

beforeEach(() => {
  vi.spyOn(clock, 'now').mockReturnValue(new Date('2026-12-09T10:00:00.000Z'));
});

describe('ticket page', () => {
  it('shows the reference, status, priority, due time, assignee and description', async () => {
    renderRoute('/w/acme/helpdesk/tickets/t1', {
      session: asEmployee,
      handlers: ticketServer({ ticket: { status: 'in_progress', priority: 'high' } }).handlers,
    });
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Cannot sign in to the rostering system',
      }),
    ).toBeVisible();
    expect(screen.getByText('HD-1017')).toBeVisible();
    expect(screen.getByText('In progress')).toBeVisible();
    expect(screen.getByText('High priority')).toBeVisible();
    expect(screen.getByText('Due in 2 days')).toBeVisible();
    expect(screen.getByText('Assigned to Alex Morgan')).toBeVisible();
    expect(screen.getByText('It says my password is wrong.')).toBeVisible();
  });

  it('shows the conversation oldest first; a reply appends without a reload; double submit sends one', async () => {
    const server = ticketServer({
      comments: [comment('c1', 'First reply'), comment('c2', 'Second reply')],
    });
    renderRoute('/w/acme/helpdesk/tickets/t1', { session: asEmployee, handlers: server.handlers });
    const conversation = await screen.findByRole('list', { name: 'Conversation' });
    const items = await within(conversation).findAllByRole('listitem');
    expect(items[0]).toHaveTextContent('First reply');
    expect(items[1]).toHaveTextContent('Second reply');

    await userEvent.type(screen.getByLabelText('Reply'), 'It works now, thanks');
    await userEvent.dblClick(screen.getByRole('button', { name: 'Send reply' }));
    expect(await within(conversation).findByText('It works now, thanks')).toBeVisible();
    expect(within(conversation).getAllByRole('listitem')).toHaveLength(3);
    expect(server.posts()).toBe(1);
    expect(screen.getByLabelText('Reply')).toHaveValue('');
  });

  it('a staff reply also refreshes the admin ticket queue and the admin dashboard', async () => {
    const server = ticketServer();
    const { queryClient } = renderRoute('/w/acme/helpdesk/tickets/t1', {
      session: asAdmin,
      handlers: server.handlers,
    });
    const queue = ['admin', 'tickets', { page: 1 }];
    queryClient.setQueryData(queue, { items: [], page: 1, pageSize: 20, total: 1 });
    queryClient.setQueryData(['admin', 'dashboard'], {});
    const conversation = await screen.findByRole('list', { name: 'Conversation' });
    await userEvent.type(screen.getByLabelText('Reply'), 'A new fuser is fitted.');
    await userEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(await within(conversation).findByText('A new fuser is fitted.')).toBeVisible();
    expect(queryClient.getQueryState(queue)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(['admin', 'dashboard'])?.isInvalidated).toBe(true);
  });

  it('a comment body with markup shows literally', async () => {
    renderRoute('/w/acme/helpdesk/tickets/t1', {
      session: asEmployee,
      handlers: ticketServer({ comments: [comment('c1', '<b>help</b>')] }).handlers,
    });
    expect(await screen.findByText('<b>help</b>')).toBeVisible();
    expect(document.querySelector('b')).toBeNull();
  });

  it('admins see an "Internal note" toggle and notes marked "Internal"', async () => {
    let sent: unknown;
    renderRoute('/w/acme/helpdesk/tickets/t1', {
      session: asAdmin,
      handlers: ticketServer({
        ticket: { canManage: true },
        comments: [comment('c1', 'Checking the logs', { isInternal: true })],
        onComment: (body) => {
          sent = body;
          return undefined;
        },
      }).handlers,
    });
    const conversation = await screen.findByRole('list', { name: 'Conversation' });
    const note = (await within(conversation).findAllByRole('listitem'))[0]!;
    expect(within(note).getByText('Internal')).toBeVisible();
    await userEvent.click(screen.getByLabelText('Internal note (only admins see it)'));
    await userEvent.type(screen.getByLabelText('Reply'), 'Password reset sent');
    await userEvent.click(screen.getByRole('button', { name: 'Add internal note' }));
    await waitFor(() => {
      expect(sent).toEqual({ body: 'Password reset sent', isInternal: true });
    });
  });

  it('employees never see the internal-note toggle', async () => {
    renderRoute('/w/acme/helpdesk/tickets/t1', {
      session: asEmployee,
      handlers: ticketServer().handlers,
    });
    await screen.findByLabelText('Reply');
    expect(screen.queryByLabelText(/Internal note/)).toBeNull();
  });

  it('the timeline tab lists events in order with who and when', async () => {
    renderRoute('/w/acme/helpdesk/tickets/t1', {
      session: asEmployee,
      handlers: [
        http.get('/api/v1/helpdesk/tickets/:id/events', () =>
          HttpResponse.json({
            items: [
              {
                id: 'e1',
                type: 'created',
                actor: people.sam,
                from: null,
                to: 'medium',
                createdAt: '2026-12-08T10:00:00.000Z',
              },
              {
                id: 'e2',
                type: 'assigned',
                actor: people.alex,
                from: null,
                to: 'Alex Morgan',
                createdAt: '2026-12-08T10:05:00.000Z',
              },
              {
                id: 'e3',
                type: 'status_changed',
                actor: people.alex,
                from: 'open',
                to: 'in_progress',
                createdAt: '2026-12-08T10:06:00.000Z',
              },
            ],
          }),
        ),
        ...ticketServer().handlers,
      ],
    });
    await userEvent.click(await screen.findByRole('tab', { name: 'Timeline' }));
    const timeline = await screen.findByRole('list', { name: 'Timeline' });
    const items = await within(timeline).findAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Sam Rivera raised the ticket with Medium priority');
    expect(items[1]).toHaveTextContent('Alex Morgan assigned it to Alex Morgan');
    expect(items[2]).toHaveTextContent('Alex Morgan changed the status from Open to In progress');
    expect(items[0]!.querySelector('time')).toHaveAttribute('dateTime', '2026-12-08T10:00:00.000Z');
  });

  it('a resolved ticket offers Reopen and Close ticket, and an unrated one a 1–5 rating', async () => {
    let status = 'resolved';
    let rating: unknown;
    renderRoute('/w/acme/helpdesk/tickets/t1', {
      session: asEmployee,
      handlers: [
        http.get('/api/v1/helpdesk/tickets/:id', () =>
          HttpResponse.json(
            ticket('t1', {
              status,
              canReopen: status === 'resolved',
              canClose: status === 'resolved',
              canRate: rating === undefined,
              satisfaction: rating === undefined ? null : 4,
            }),
          ),
        ),
        http.post('/api/v1/helpdesk/tickets/:id/rating', async ({ request }) => {
          rating = await request.json();
          return HttpResponse.json(ticket('t1', { status, satisfaction: 4, canRate: false }));
        }),
        http.post('/api/v1/helpdesk/tickets/:id/close', () => {
          status = 'closed';
          return HttpResponse.json(ticket('t1', { status, canComment: false }));
        }),
        ...ticketServer().handlers,
      ],
    });
    expect(await screen.findByRole('button', { name: 'Reopen' })).toBeVisible();
    const rate = screen.getByRole('group', { name: 'How did we do?' });
    await userEvent.click(within(rate).getByRole('button', { name: '4 out of 5' }));
    await waitFor(() => {
      expect(rating).toEqual({ rating: 4 });
    });
    expect(await screen.findByText('You rated this 4 out of 5.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Close ticket' }));
    expect(await screen.findByText('Closed')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Reopen' })).toBeNull();
  });

  it('TICKET_CLOSED on a reply shows its message', async () => {
    renderRoute('/w/acme/helpdesk/tickets/t1', {
      session: asEmployee,
      handlers: ticketServer({ onComment: () => problem(409, 'TICKET_CLOSED') }).handlers,
    });
    await userEvent.type(await screen.findByLabelText('Reply'), 'Hello?');
    await userEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This ticket is closed. Raise a new one if you still need help.',
    );
  });

  it('a closed ticket has no reply box', async () => {
    renderRoute('/w/acme/helpdesk/tickets/t1', {
      session: asEmployee,
      handlers: ticketServer({ ticket: { status: 'closed', canComment: false } }).handlers,
    });
    expect(await screen.findByText('This ticket is closed.')).toBeVisible();
    expect(screen.queryByLabelText('Reply')).toBeNull();
  });

  it('a ticket you cannot see shows "We couldn\'t find that ticket."', async () => {
    renderRoute('/w/acme/helpdesk/tickets/nope', {
      session: asEmployee,
      handlers: [http.get('/api/v1/helpdesk/tickets/:id', () => problem(404, 'NOT_FOUND'))],
    });
    expect(await screen.findByText("We couldn't find that ticket.")).toBeVisible();
  });
});
