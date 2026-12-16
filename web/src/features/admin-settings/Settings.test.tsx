import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { Organization, PublicUser } from '@/api/types';
import { contractFixture } from '@/test/contracts';
import { acme, admin, owner, problem } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const asOwner = { user: owner, organization: acme };
const ALEX = 'a1000000-0000-4000-8000-000000000009';
const person = (id: string, fullName: string, role: string) => ({
  ...(contractFixture('admin-users') as { items: object[] }).items[0],
  id,
  fullName,
  role,
});
const people = http.get('/api/v1/admin/users', ({ request }) => {
  const role = new URL(request.url).searchParams.get('role');
  const everyone = [
    person(owner.id, 'Olivia Owner', 'owner'),
    person(ALEX, 'Alex Morgan', 'admin'),
    person('e1', 'Sam Rivera', 'employee'),
  ];
  const items = role ? everyone.filter((p) => p.role === role) : everyone;
  return HttpResponse.json({ items, page: 1, pageSize: 100, total: items.length });
});

/** GET /organization answers whatever the workspace is now. */
function workspace(start: Organization = acme) {
  const state = { org: { ...start } };
  return {
    state,
    handler: http.get('/api/v1/organization', () => HttpResponse.json(state.org)),
  };
}

const sidebar = () => screen.getByRole('navigation', { name: 'Main' }).parentElement!;

describe('workspace settings', () => {
  it('the owner uploads a logo and the sidebar shows it at once; Remove logo restores the initials', async () => {
    const ws = workspace();
    let sent = '';
    renderRoute('/w/acme/admin/settings', {
      session: asOwner,
      handlers: [
        ws.handler,
        http.put('/api/v1/admin/organization/logo', async ({ request }) => {
          sent = await ((await request.formData()).get('logo') as File).text();
          ws.state.org = { ...ws.state.org, logoUrl: 'https://files.test/logo.png' };
          return HttpResponse.json(ws.state.org);
        }),
        http.delete('/api/v1/admin/organization/logo', () => {
          ws.state.org = { ...ws.state.org, logoUrl: null };
          return HttpResponse.json(ws.state.org);
        }),
      ],
    });
    const section = await screen.findByRole('region', { name: 'Logo' });
    expect(within(sidebar()).getByText('AH')).toBeInTheDocument();
    expect(sidebar().querySelector('img')).toBeNull();
    const user = userEvent.setup();
    await user.upload(
      within(section).getByLabelText('Upload a logo'),
      new File(['png'], 'logo.png', { type: 'image/png' }),
    );
    await waitFor(() => {
      expect(sidebar().querySelector('img')).toHaveAttribute('src', 'https://files.test/logo.png');
    });
    expect(sent).toBe('png');
    expect(within(section).getByRole('img', { name: 'Current logo' })).toBeVisible();
    await user.click(within(section).getByRole('button', { name: 'Remove logo' }));
    await waitFor(() => {
      expect(sidebar().querySelector('img')).toBeNull();
    });
    expect(within(sidebar()).getByText('AH')).toBeInTheDocument();
  });

  it('an admin sees "Only the owner, Olivia Owner, can change these settings." and no controls', async () => {
    renderRoute('/w/acme/admin/settings', {
      session: { user: admin, organization: acme },
      handlers: [people],
    });
    expect(
      await screen.findByText('Only the owner, Olivia Owner, can change these settings.'),
    ).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Logo' })).toBeNull();
    for (const name of ['Remove logo', 'Transfer ownership', 'Delete workspace']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(screen.queryByLabelText('New owner')).toBeNull();
  });

  it('transfer: choose an active admin, confirm "Make Alex Morgan the owner? You will become an admin."; afterwards the owner controls disappear without a reload', async () => {
    const ws = workspace();
    let me: PublicUser = owner;
    const sent: unknown[] = [];
    renderRoute('/w/acme/admin/settings', {
      session: asOwner,
      handlers: [
        ws.handler,
        people,
        http.get('/api/v1/auth/me', () => HttpResponse.json({ user: me })),
        http.post('/api/v1/admin/organization/transfer-ownership', async ({ request }) => {
          sent.push(await request.json());
          me = { ...owner, role: 'admin' };
          return new HttpResponse(null, { status: 204 });
        }),
      ],
    });
    const section = await screen.findByRole('region', { name: 'Transfer ownership' });
    const user = userEvent.setup();
    const select = within(section).getByLabelText('New owner');
    await waitFor(() => {
      expect(
        within(select)
          .getAllByRole('option')
          .map((o) => o.textContent),
      ).toEqual(['Choose an admin', 'Alex Morgan']);
    });
    await user.selectOptions(select, 'Alex Morgan');
    await user.click(within(section).getByRole('button', { name: 'Transfer ownership' }));
    const confirm = await screen.findByRole('dialog', { name: 'Make Alex Morgan the owner?' });
    expect(within(confirm).getByText('You will become an admin.')).toBeVisible();
    await user.click(within(confirm).getByRole('button', { name: 'Make owner' }));
    expect(await screen.findByText(/^Only the owner/)).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Transfer ownership' })).toBeNull();
    expect(sent).toEqual([{ userId: ALEX }]);
  });

  it('TRANSFER_TARGET_INVALID shows its message', async () => {
    const ws = workspace();
    renderRoute('/w/acme/admin/settings', {
      session: asOwner,
      handlers: [
        ws.handler,
        people,
        http.post('/api/v1/admin/organization/transfer-ownership', () =>
          problem(422, 'TRANSFER_TARGET_INVALID', {
            detail: 'The new owner must be an active admin',
          }),
        ),
      ],
    });
    const section = await screen.findByRole('region', { name: 'Transfer ownership' });
    const user = userEvent.setup();
    await waitFor(() => {
      expect(within(section).getByRole('option', { name: 'Alex Morgan' })).toBeInTheDocument();
    });
    await user.selectOptions(within(section).getByLabelText('New owner'), 'Alex Morgan');
    await user.click(within(section).getByRole('button', { name: 'Transfer ownership' }));
    const confirm = await screen.findByRole('dialog', { name: 'Make Alex Morgan the owner?' });
    await user.click(within(confirm).getByRole('button', { name: 'Make owner' }));
    expect(await within(confirm).findByText('The new owner must be an active admin')).toBeVisible();
  });

  it('delete: the owner types the password and the workspace name; CONFIRMATION_MISMATCH and PASSWORD_INCORRECT show their messages; success shows the pending-deletion page', async () => {
    const ws = workspace();
    const answers = [
      problem(422, 'CONFIRMATION_MISMATCH', { detail: 'Type the workspace name to confirm' }),
      problem(400, 'PASSWORD_INCORRECT', { detail: 'Current password is incorrect' }),
    ];
    const sent: unknown[] = [];
    renderRoute('/w/acme/admin/settings', {
      session: asOwner,
      handlers: [
        ws.handler,
        http.post('/api/v1/admin/organization/deletion', async ({ request }) => {
          sent.push(await request.json());
          const refused = answers.shift();
          if (refused) return refused;
          ws.state.org = {
            ...ws.state.org,
            status: 'pending_deletion',
            deletionRequestedAt: '2026-12-12T10:00:00.000Z',
            deletionScheduledFor: '2026-12-19T10:00:00.000Z',
          };
          return HttpResponse.json({
            status: 'pending_deletion',
            deletionRequestedAt: '2026-12-12T10:00:00.000Z',
            deletionScheduledFor: '2026-12-19T10:00:00.000Z',
          });
        }),
      ],
    });
    const section = await screen.findByRole('region', { name: 'Delete this workspace' });
    const user = userEvent.setup();
    await user.type(within(section).getByLabelText('Your password'), 'test-password');
    await user.type(within(section).getByLabelText('Type acme to confirm'), 'acm');
    await user.click(within(section).getByRole('button', { name: 'Delete workspace' }));
    expect(await within(section).findByText('Type the workspace name to confirm')).toBeVisible();
    await user.type(within(section).getByLabelText('Type acme to confirm'), 'e');
    await user.click(within(section).getByRole('button', { name: 'Delete workspace' }));
    expect(await within(section).findByText("That password isn't right.")).toBeVisible();
    await user.click(within(section).getByRole('button', { name: 'Delete workspace' }));
    expect(
      await screen.findByText('This workspace will be deleted on 19 December 2026.'),
    ).toBeVisible();
    expect(sent.at(-1)).toEqual({ password: 'test-password', confirmSlug: 'acme' });
  });

  it('a sandbox owner sees "Demo workspaces close on their own." instead of the delete section (SANDBOX_NOT_DELETABLE)', async () => {
    const sandbox = { ...acme, isSandbox: true, expiresAt: '2026-12-20T10:00:00.000Z' };
    renderRoute('/w/acme/admin/settings', {
      session: { user: owner, organization: sandbox },
      handlers: [workspace(sandbox).handler],
    });
    expect(await screen.findByText('Demo workspaces close on their own.')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Delete this workspace' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete workspace' })).toBeNull();
  });
});

describe('pending deletion', () => {
  const pending: Organization = {
    ...acme,
    status: 'pending_deletion',
    deletionRequestedAt: '2026-12-12T10:00:00.000Z',
    deletionScheduledFor: '2026-12-19T10:00:00.000Z',
  };

  it('a signed-in owner of a pending_deletion workspace sees "This workspace will be deleted on 19 December 2026." with Cancel deletion and Sign out on every workspace URL, and no other API request is sent', async () => {
    for (const path of ['/w/acme/home', '/w/acme/documents', '/w/acme/admin/settings']) {
      const asked: string[] = [];
      const { unmount } = renderRoute(path, {
        session: { user: owner, organization: pending },
        handlers: [
          http.all('*', ({ request }) => {
            asked.push(`${request.method} ${new URL(request.url).pathname}`);
            return undefined;
          }),
        ],
      });
      expect(
        await screen.findByText('This workspace will be deleted on 19 December 2026.'),
      ).toBeVisible();
      expect(screen.getByRole('button', { name: 'Cancel deletion' })).toBeVisible();
      expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
      expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
      // Give any stray query a moment to fire.
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect({ path, asked }).toEqual({ path, asked: [] });
      unmount();
    }
  });

  it('Cancel deletion (DELETE /admin/organization/deletion) returns to Home', async () => {
    const ws = workspace(pending);
    let cancelled = false;
    const { router } = renderRoute('/w/acme/admin/settings', {
      session: { user: owner, organization: pending },
      handlers: [
        ws.handler,
        http.delete('/api/v1/admin/organization/deletion', () => {
          cancelled = true;
          ws.state.org = {
            ...acme,
            status: 'active',
            deletionRequestedAt: null,
            deletionScheduledFor: null,
          };
          return HttpResponse.json({ status: 'active' });
        }),
      ],
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Cancel deletion' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/home');
    });
    expect(cancelled).toBe(true);
    expect(await screen.findByRole('navigation', { name: 'Main' })).toBeVisible();
  });
});
