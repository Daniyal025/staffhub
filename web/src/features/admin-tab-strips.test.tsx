import { screen } from '@testing-library/react';
import { acme, admin } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

// The tabs' underline sits 1px below the strip; with overflow-x-auto alone the strip also
// scrolls vertically, and Windows draws a scrollbar beside the tabs.
describe('admin tab strips', () => {
  it.each([
    ['/w/acme/admin/leave/types', 'Leave admin'],
    ['/w/acme/admin/helpdesk/categories', 'Helpdesk admin'],
  ])('%s: the %s strip scrolls sideways only', async (path, name) => {
    renderRoute(path, { session: { user: admin, organization: acme } });
    const strip = await screen.findByRole('navigation', { name });
    expect(strip).toHaveClass('overflow-x-auto');
    expect(strip).toHaveClass('overflow-y-hidden');
  });
});
