import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { tokenStore } from '@/api/client';
import { contractFixture } from '@/test/contracts';
import { acme, admin, problem } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const OP_TOKEN = 'operator-token';
const workspacesPage = contractFixture('operator-workspaces') as {
  items: { id: string; name: string; slug: string; status: string }[];
};
const NORTHWIND = workspacesPage.items[0]!;

const detail = (overrides: Record<string, unknown> = {}) => ({
  ...NORTHWIND,
  storageUsedBytes: 120 * 1024 * 1024,
  storageQuotaBytes: 500 * 1024 * 1024,
  ...overrides,
});

/** The operator API: login hands out OP_TOKEN, and every operator request is recorded. */
function operatorServer() {
  const seen: { path: string; auth: string | null }[] = [];
  return {
    seen,
    handlers: [
      http.all('*', ({ request }) => {
        seen.push({
          path: `${request.method} ${new URL(request.url).pathname}${new URL(request.url).search}`,
          auth: request.headers.get('Authorization'),
        });
        return undefined;
      }),
      http.post('/api/v1/operator/auth/login', async ({ request }) => {
        const body = (await request.json()) as { email: string; password: string; totp: string };
        if (body.totp !== '123456') {
          return problem(401, 'INVALID_CREDENTIALS', {
            detail: 'Email, password or code is incorrect',
          });
        }
        return HttpResponse.json({ accessToken: OP_TOKEN, expiresIn: 3600 });
      }),
      http.get('/api/v1/operator/auth/me', () =>
        HttpResponse.json({ id: 'op1', email: 'ops@staffhub.test' }),
      ),
    ],
  };
}

async function signIn(user: ReturnType<typeof userEvent.setup>, code = '123456') {
  await user.type(await screen.findByLabelText('Email'), 'ops@staffhub.test');
  await user.type(screen.getByLabelText('Password'), 'operator-test-password');
  await user.type(screen.getByLabelText('6-digit code'), code);
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('operator console', () => {
  it('/operator/login takes email, password and the 6-digit code; INVALID_CREDENTIALS shows "That email, password or code is wrong."', async () => {
    const ops = operatorServer();
    const { router } = renderRoute('/operator/login', { handlers: ops.handlers });
    const user = userEvent.setup();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Operator sign-in' }),
    ).toBeVisible();
    await signIn(user, '000000');
    expect(await screen.findByText('That email, password or code is wrong.')).toBeVisible();
    await user.clear(screen.getByLabelText('6-digit code'));
    await user.type(screen.getByLabelText('6-digit code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/operator');
    });
    expect(await screen.findByText('StaffHub operator')).toBeVisible();
    expect(screen.getByText('ops@staffhub.test')).toBeVisible();
  });

  it('it says "Reloading this page signs you out." and keeps the token only in memory (sessionStorage and localStorage stay empty)', async () => {
    const ops = operatorServer();
    renderRoute('/operator/login', { handlers: ops.handlers });
    expect(await screen.findByText('Reloading this page signs you out.')).toBeVisible();
    const user = userEvent.setup();
    await signIn(user);
    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
    expect(document.cookie).not.toContain(OP_TOKEN);
  });

  it('the overview shows workspaces by status, live sandboxes against the cap, mail sent today against the global cap and queued, and open abuse reports', async () => {
    const ops = operatorServer();
    renderRoute('/operator', { handlers: ops.handlers });
    const user = userEvent.setup();
    await signIn(user);
    const workspaces = await screen.findByRole('region', { name: 'Workspaces' });
    for (const [label, count] of [
      ['Active', '1'],
      ['Pending verification', '0'],
      ['Suspended', '1'],
      ['Pending deletion', '0'],
    ]) {
      expect(within(workspaces).getByRole('link', { name: `${count!} ${label!}` })).toBeVisible();
    }
    expect(screen.getByRole('meter', { name: 'Live demos' })).toHaveAttribute(
      'aria-valuetext',
      '0 of 200 demos live',
    );
    expect(screen.getByRole('meter', { name: 'Mail today' })).toHaveAttribute(
      'aria-valuetext',
      '0 of 300 emails sent today',
    );
    expect(screen.getByText('0 waiting to send')).toBeVisible();
    expect(screen.getByRole('link', { name: '1 open abuse report' })).toHaveAttribute(
      'href',
      '/operator/abuse-reports?status=open',
    );
  });

  it('workspaces filter by status, search and "Include demos" in the URL; a row opens the detail with users, storage and dates, never content', async () => {
    const ops = operatorServer();
    const { router } = renderRoute('/operator/workspaces', {
      handlers: [
        ...ops.handlers,
        http.get('/api/v1/operator/workspaces/:id', () => HttpResponse.json(detail())),
      ],
    });
    const user = userEvent.setup();
    await signIn(user);
    const table = await screen.findByRole('table', { name: 'Workspaces' });
    const lists = () =>
      ops.seen.filter((s) => s.path.startsWith('GET /api/v1/operator/workspaces?'));
    await user.selectOptions(screen.getByLabelText('Status'), 'suspended');
    await waitFor(() => {
      expect(lists().at(-1)?.path).toContain('status=suspended');
    });
    await user.type(screen.getByLabelText('Search workspaces'), 'north');
    await waitFor(() => {
      expect(lists().at(-1)?.path).toContain('q=north');
    });
    await user.click(screen.getByLabelText('Include demos'));
    await waitFor(() => {
      expect(lists().at(-1)?.path).toBe(
        'GET /api/v1/operator/workspaces?page=1&pageSize=20&status=suspended&q=north&includeSandboxes=true',
      );
    });
    expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toEqual({
      status: 'suspended',
      q: 'north',
      demos: 'true',
    });

    await user.click(within(table).getByRole('link', { name: NORTHWIND.name }));
    expect(await screen.findByRole('heading', { level: 1, name: NORTHWIND.name })).toBeVisible();
    expect(router.state.location.pathname).toBe(`/operator/workspaces/${NORTHWIND.id}`);
    expect(screen.getByText('0 of 50 people')).toBeVisible();
    expect(screen.getByText('120 MB of 500 MB')).toBeVisible();
    expect(screen.getByText('northwind')).toBeVisible();
    expect(screen.getByText('Created')).toBeVisible();
    // Only operator routes are ever called: the console reads no workspace content.
    expect(
      ops.seen.filter((s) => !s.path.includes('/api/v1/operator/')).map((s) => s.path),
    ).toEqual([]);
  });

  it('Suspend asks for a reason and confirms; Reactivate confirms; WORKSPACE_STATE_CONFLICT shows its message and refetches', async () => {
    const ops = operatorServer();
    let current = detail({ status: 'active' });
    const sent: string[] = [];
    renderRoute(`/operator/workspaces/${NORTHWIND.id}`, {
      handlers: [
        ...ops.handlers,
        http.get('/api/v1/operator/workspaces/:id', () => HttpResponse.json(current)),
        http.post('/api/v1/operator/workspaces/:id/suspend', async ({ request }) => {
          sent.push(`suspend ${JSON.stringify(await request.json())}`);
          if (current.status !== 'active') {
            return problem(409, 'WORKSPACE_STATE_CONFLICT', {
              detail:
                'Only a workspace that is active can be changed this way; this one is suspended',
            });
          }
          current = { ...current, status: 'suspended' };
          return HttpResponse.json(current);
        }),
        http.post('/api/v1/operator/workspaces/:id/reactivate', () => {
          sent.push('reactivate');
          current = { ...current, status: 'active' };
          return HttpResponse.json(current);
        }),
      ],
    });
    const user = userEvent.setup();
    await signIn(user);
    const status = () => screen.getByRole('region', { name: 'Status' });
    await user.click(await screen.findByRole('button', { name: 'Suspend workspace' }));
    let dialog = await screen.findByRole('dialog', { name: `Suspend ${NORTHWIND.name}?` });
    await user.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    expect(await within(dialog).findByText('Give a reason.')).toBeVisible();
    await user.type(within(dialog).getByLabelText('Reason'), 'Spam reports confirmed');
    await user.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    await waitFor(() => {
      expect(within(status()).getByText('Suspended')).toBeVisible();
    });
    expect(sent).toEqual([`suspend ${JSON.stringify({ reason: 'Spam reports confirmed' })}`]);

    await user.click(screen.getByRole('button', { name: 'Reactivate workspace' }));
    dialog = await screen.findByRole('dialog', { name: `Reactivate ${NORTHWIND.name}?` });
    await user.click(within(dialog).getByRole('button', { name: 'Reactivate' }));
    await waitFor(() => {
      expect(within(status()).getByText('Active')).toBeVisible();
    });

    // Another operator suspends it meanwhile; this page still shows Active.
    current = { ...current, status: 'suspended' };
    const gets = () =>
      ops.seen.filter((s) => s.path === `GET /api/v1/operator/workspaces/${NORTHWIND.id}`).length;
    const before = gets();
    await user.click(screen.getByRole('button', { name: 'Suspend workspace' }));
    dialog = await screen.findByRole('dialog', { name: `Suspend ${NORTHWIND.name}?` });
    await user.type(within(dialog).getByLabelText('Reason'), 'Again');
    await user.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    expect(
      await screen.findByText(
        'Only a workspace that is active can be changed this way; this one is suspended',
      ),
    ).toBeVisible();
    await waitFor(() => {
      expect(gets()).toBeGreaterThan(before);
    });
    await waitFor(() => {
      expect(within(status()).getByText('Suspended')).toBeVisible();
    });
    expect(screen.getByRole('button', { name: 'Reactivate workspace' })).toBeVisible();
  });

  it('abuse reports filter by status; Resolve or Dismiss with an optional note', async () => {
    const ops = operatorServer();
    const report = (
      contractFixture('operator-abuse-reports') as { items: Record<string, unknown>[] }
    ).items[0]!;
    const sent: unknown[] = [];
    let status = 'open';
    const { router } = renderRoute('/operator/abuse-reports', {
      handlers: [
        ...ops.handlers,
        http.get('/api/v1/operator/abuse-reports', () =>
          HttpResponse.json({ items: [{ ...report, status }], page: 1, pageSize: 20, total: 1 }),
        ),
        http.post('/api/v1/operator/abuse-reports/:id/resolve', async ({ request }) => {
          const body = (await request.json()) as { status: string };
          sent.push(body);
          status = body.status;
          return HttpResponse.json({ ...report, status });
        }),
      ],
    });
    const user = userEvent.setup();
    await signIn(user);
    const list = await screen.findByRole('list', { name: 'Abuse reports' });
    expect(within(list).getByText('This workspace sends unsolicited mail.')).toBeVisible();
    expect(within(list).getByText('test-org', { exact: false })).toBeVisible();
    await user.selectOptions(screen.getByLabelText('Status'), 'open');
    await waitFor(() => {
      expect(router.state.location.search).toBe('?status=open');
    });
    expect(ops.seen.at(-1)?.path).toContain('status=open');

    await user.click(within(list).getByRole('button', { name: 'Resolve' }));
    let dialog = await screen.findByRole('dialog', { name: 'Resolve this report?' });
    await user.type(within(dialog).getByLabelText('Note (optional)'), 'Workspace suspended');
    await user.click(within(dialog).getByRole('button', { name: 'Resolve' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    status = 'open';
    await user.selectOptions(screen.getByLabelText('Status'), '');
    await user.click(
      await within(screen.getByRole('list', { name: 'Abuse reports' })).findByRole('button', {
        name: 'Dismiss',
      }),
    );
    dialog = await screen.findByRole('dialog', { name: 'Dismiss this report?' });
    await user.click(within(dialog).getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => {
      expect(sent).toEqual([
        { status: 'resolved', note: 'Workspace suspended' },
        { status: 'dismissed' },
      ]);
    });
  });

  it('the platform audit log lists entries newest first', async () => {
    const ops = operatorServer();
    renderRoute('/operator/audit-log', {
      handlers: [
        ...ops.handlers,
        http.get('/api/v1/operator/audit-log', () =>
          HttpResponse.json({
            items: [
              {
                id: 'p2',
                operatorId: 'op1',
                action: 'workspace.suspended',
                targetType: 'organization',
                targetId: NORTHWIND.id,
                details: { reason: 'Spam' },
                createdAt: '2026-12-15T10:00:00.000Z',
              },
              {
                id: 'p1',
                operatorId: null,
                action: 'workspace.purged',
                targetType: 'organization',
                targetId: null,
                details: {},
                createdAt: '2026-12-14T03:00:00.000Z',
              },
            ],
            page: 1,
            pageSize: 20,
            total: 2,
          }),
        ),
      ],
    });
    const user = userEvent.setup();
    await signIn(user);
    const list = await screen.findByRole('list', { name: 'Platform audit entries' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]!).getByText('An operator suspended a workspace.')).toBeVisible();
    expect(within(items[0]!).getByText(/15 Dec 2026/)).toBeVisible();
    expect(within(items[0]!).getByText(/Spam/)).toBeVisible();
    expect(
      within(items[1]!).getByText('A clean-up job deleted a workspace for good.'),
    ).toBeVisible();
  });

  it('a 401 mid-use lands on /operator/login with "Your operator session ended. Sign in again."', async () => {
    const ops = operatorServer();
    let expired = false;
    const { router } = renderRoute('/operator', {
      handlers: [
        ...ops.handlers,
        http.get('/api/v1/operator/workspaces', () =>
          expired ? problem(401, 'TOKEN_EXPIRED') : undefined,
        ),
      ],
    });
    const user = userEvent.setup();
    await signIn(user);
    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    expired = true;
    await user.click(screen.getByRole('link', { name: 'Workspaces' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/operator/login');
    });
    expect(await screen.findByText('Your operator session ended. Sign in again.')).toBeVisible();
  });

  it('the operator client never sends the workspace access token, and workspace pages never send the operator token', async () => {
    const ops = operatorServer();
    tokenStore.set('workspace-token');
    const first = renderRoute('/operator/workspaces', { handlers: ops.handlers });
    const user = userEvent.setup();
    await signIn(user);
    await screen.findByRole('table', { name: 'Workspaces' });
    const operatorCalls = ops.seen.filter((s) => s.path.includes('/api/v1/operator/'));
    expect(operatorCalls.length).toBeGreaterThan(2);
    for (const call of operatorCalls) {
      expect(call.auth === null || call.auth === `Bearer ${OP_TOKEN}`).toBe(true);
    }
    expect(operatorCalls.some((c) => c.auth === `Bearer ${OP_TOKEN}`)).toBe(true);
    first.unmount();

    ops.seen.length = 0;
    renderRoute('/w/acme/home', {
      session: { user: admin, organization: acme },
      handlers: ops.handlers,
    });
    expect(await screen.findByRole('navigation', { name: 'Main' })).toBeVisible();
    await waitFor(() => {
      expect(ops.seen.length).toBeGreaterThan(0);
    });
    expect(ops.seen.map((s) => s.auth)).not.toContain(`Bearer ${OP_TOKEN}`);
  });
});
