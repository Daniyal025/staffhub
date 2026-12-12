import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { contractFixture } from '@/test/contracts';
import { acme, admin, employee, owner } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const dashboardWith = (pendingApprovals: number) =>
  http.get('/api/v1/dashboard', () =>
    HttpResponse.json({ ...(contractFixture('dashboard') as object), pendingApprovals }),
  );

describe('app shell', () => {
  it('the sidebar lists Home, News, Directory, Departments, Leave, Helpdesk and Documents, marks the current page with aria-current, and shows the organisation name', async () => {
    renderRoute('/w/acme/leave', { session: { user: employee, organization: acme } });
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    for (const name of [
      'Home',
      'News',
      'Directory',
      'Departments',
      'Leave',
      'Helpdesk',
      'Documents',
    ]) {
      expect(within(nav).getByRole('link', { name })).toBeVisible();
    }
    expect(within(nav).getByRole('link', { name: 'Leave' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');
    expect(within(nav).getByRole('link', { name: 'Leave' })).toHaveAttribute(
      'href',
      '/w/acme/leave',
    );
    expect(screen.getAllByText('Acme Health')[0]).toBeVisible();
  });

  it('Approvals appears under Leave with the pending count from dashboard.pendingApprovals when it is above 0', async () => {
    renderRoute('/w/acme/home', {
      session: { user: employee, organization: acme },
      handlers: [dashboardWith(2)],
    });
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(await within(nav).findByRole('link', { name: 'Approvals, 2 waiting' })).toHaveAttribute(
      'href',
      '/w/acme/leave/approvals',
    );
  });

  it('Approvals is hidden from an employee with nothing to decide, and shown to an admin', async () => {
    const first = renderRoute('/w/acme/home', {
      session: { user: employee, organization: acme },
      handlers: [dashboardWith(0)],
    });
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    await waitFor(() => {
      expect(first.queryClient.getQueryData(['dashboard'])).toBeDefined();
    });
    expect(within(nav).queryByRole('link', { name: /Approvals/ })).toBeNull();
    first.unmount();

    renderRoute('/w/acme/home', {
      session: { user: admin, organization: acme },
      handlers: [dashboardWith(0)],
    });
    const adminNav = await screen.findByRole('navigation', { name: 'Main' });
    expect(await within(adminNav).findByRole('link', { name: 'Approvals' })).toBeVisible();
  });

  it('Get started appears for the owner and admins until dismissed', async () => {
    const view = renderRoute('/w/acme/home', { session: { user: owner, organization: acme } });
    expect(
      within(await screen.findByRole('navigation', { name: 'Main' })).getByRole('link', {
        name: 'Get started',
      }),
    ).toHaveAttribute('href', '/w/acme/get-started');
    view.unmount();

    localStorage.setItem(
      `staffhub.getStarted.${acme.id}`,
      JSON.stringify({ reviewed: [], dismissed: true }),
    );
    renderRoute('/w/acme/home', { session: { user: owner, organization: acme } });
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'Get started' })).toBeNull();
  });

  it('an employee never sees Get started', async () => {
    renderRoute('/w/acme/home', { session: { user: employee, organization: acme } });
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'Get started' })).toBeNull();
  });

  it('a narrow screen has an "Open menu" button that opens the navigation in a dialog', async () => {
    renderRoute('/w/acme/home', { session: { user: employee, organization: acme } });
    await userEvent.click(await screen.findByRole('button', { name: 'Open menu' }));
    const dialog = await screen.findByRole('dialog', { name: 'Menu' });
    expect(within(dialog).getByRole('link', { name: 'Helpdesk' })).toBeVisible();
    await userEvent.click(within(dialog).getByRole('link', { name: 'Helpdesk' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Menu' })).toBeNull();
    });
  });

  it('the theme menu offers Light, Dark and Match system and applies the choice', async () => {
    renderRoute('/w/acme/home', { session: { user: employee, organization: acme } });
    await userEvent.click(await screen.findByRole('button', { name: 'Theme' }));
    expect(await screen.findByRole('menuitemradio', { name: 'Light' })).toBeVisible();
    expect(screen.getByRole('menuitemradio', { name: 'Match system' })).toBeVisible();
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('staffhub.theme')).toBe('dark');
  });

  it('the account menu offers Profile, Sign out and Sign out everywhere', async () => {
    let loggedOut = false;
    const { router } = renderRoute('/w/acme/home', {
      session: { user: employee, organization: acme },
      handlers: [
        http.post('/api/v1/auth/logout', () => {
          loggedOut = true;
          return new HttpResponse(null, { status: 204 });
        }),
      ],
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Account: Sam Rivera' }));
    expect(await screen.findByRole('menuitem', { name: 'Profile' })).toBeVisible();
    expect(screen.getByRole('menuitem', { name: 'Sign out everywhere' })).toBeVisible();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/login');
    });
    expect(router.state.location.search).toBe('');
    expect(loggedOut).toBe(true);
  });

  it('a skip link jumps to the main content', async () => {
    renderRoute('/w/acme/home', { session: { user: employee, organization: acme } });
    expect(await screen.findByRole('link', { name: 'Skip to content' })).toHaveAttribute(
      'href',
      '#main',
    );
  });
});
