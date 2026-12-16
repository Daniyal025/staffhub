import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { acme, employee } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const signedIn = { user: employee, organization: acme };

describe('page changes', () => {
  it('navigating from Home to Leave sets the title "Leave – Acme Health – StaffHub" and focuses the Leave heading', async () => {
    renderRoute('/w/acme/home', { session: signedIn });
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    await userEvent.click(within(nav).getByRole('link', { name: 'Leave' }));
    const heading = await screen.findByRole('heading', { level: 1, name: 'Leave' });
    await waitFor(() => {
      expect(document.title).toBe('Leave – Acme Health – StaffHub');
    });
    expect(heading).toHaveFocus();
  });

  it('the first page load sets the title but does not move focus', async () => {
    renderRoute('/w/acme/leave', { session: signedIn });
    const heading = await screen.findByRole('heading', { level: 1, name: 'Leave' });
    await waitFor(() => {
      expect(document.title).toBe('Leave – Acme Health – StaffHub');
    });
    expect(heading).not.toHaveFocus();
  });
});
