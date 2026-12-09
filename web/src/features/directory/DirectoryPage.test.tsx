import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { contractFixture } from '@/test/contracts';
import { acme, employee, problem } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const signedIn = { user: employee, organization: acme };
const departments = (contractFixture('departments') as { items: { id: string; name: string }[] })
  .items;
const nursing = departments.find((d) => d.name === 'Nursing')!;

describe('directory', () => {
  it('lists people with their title, department and a link to their profile', async () => {
    renderRoute('/w/acme/directory', { session: signedIn });
    expect(await screen.findByRole('heading', { level: 1, name: 'Directory' })).toBeVisible();
    const link = await screen.findByRole('link', { name: 'Aiko Sandoval' });
    expect(link).toHaveAttribute('href', '/w/acme/directory/72fcff04-6f2e-4589-9a9e-222b69657d49');
    const row = link.closest('li')!;
    expect(within(row).getByText(/Support Technician/)).toBeVisible();
    expect(within(row).getByText(/IT Services/)).toBeVisible();
    expect(within(row).getByRole('link', { name: 'aiko.sandoval@staffhub.test' })).toHaveAttribute(
      'href',
      'mailto:aiko.sandoval@staffhub.test',
    );
  });

  it('searches with q (debounced) and filters by department; the URL keeps q and departmentId', async () => {
    const asked: URLSearchParams[] = [];
    const { router } = renderRoute('/w/acme/directory', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/directory', ({ request }) => {
          asked.push(new URL(request.url).searchParams);
          return HttpResponse.json(contractFixture('directory') as object);
        }),
      ],
    });
    await screen.findByRole('link', { name: 'Aiko Sandoval' });
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search people' }), 'nur');
    await waitFor(() => {
      expect(asked.at(-1)?.get('q')).toBe('nur');
    });
    expect(asked.some((p) => p.get('q') === 'n' || p.get('q') === 'nu')).toBe(false);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Department' }), 'Nursing');
    await waitFor(() => {
      expect(asked.at(-1)?.get('departmentId')).toBe(nursing.id);
    });
    expect(asked.at(-1)?.get('q')).toBe('nur');
    expect(new URLSearchParams(router.state.location.search).get('q')).toBe('nur');
    expect(new URLSearchParams(router.state.location.search).get('departmentId')).toBe(nursing.id);
  });

  it('opening a link with q and departmentId fills the search and the filter', async () => {
    let asked: URLSearchParams | undefined;
    renderRoute(`/w/acme/directory?q=aiko&departmentId=${nursing.id}`, {
      session: signedIn,
      handlers: [
        http.get('/api/v1/directory', ({ request }) => {
          asked = new URL(request.url).searchParams;
          return HttpResponse.json(contractFixture('directory') as object);
        }),
      ],
    });
    expect(await screen.findByRole('searchbox', { name: 'Search people' })).toHaveValue('aiko');
    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'Department' })).toHaveValue(nursing.id);
    });
    expect(asked?.get('q')).toBe('aiko');
    expect(asked?.get('departmentId')).toBe(nursing.id);
  });

  it('with no matches it says so', async () => {
    renderRoute('/w/acme/directory?q=zzz', {
      session: signedIn,
      handlers: [
        http.get('/api/v1/directory', () =>
          HttpResponse.json({ items: [], page: 1, pageSize: 25, total: 0 }),
        ),
      ],
    });
    expect(await screen.findByText('No one matches "zzz".')).toBeVisible();
  });
});

describe('profile', () => {
  const profile = {
    ...(contractFixture('directory-profile') as object),
    phone: '+1 555 0142',
    extension: '4786',
    location: 'Admin Building, Floor 1',
    hiredOn: '2021-03-15',
    manager: {
      id: 'm1',
      fullName: 'Jordan Blake',
      jobTitle: 'Chief People Officer',
      avatarUrl: null,
    },
  };

  it('shows contact details as links, the manager and direct reports, each linking to their profile', async () => {
    renderRoute('/w/acme/directory/31432d75-855c-476a-a195-cc02b3440fea', {
      session: signedIn,
      handlers: [http.get('/api/v1/directory/:id', () => HttpResponse.json(profile))],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Alex Morgan' })).toBeVisible();
    expect(screen.getByText('Intranet Administrator')).toBeVisible();
    expect(screen.getByRole('link', { name: 'admin@staffhub.test' })).toHaveAttribute(
      'href',
      'mailto:admin@staffhub.test',
    );
    expect(screen.getByRole('link', { name: '+1 555 0142' })).toHaveAttribute(
      'href',
      'tel:+15550142',
    );
    expect(screen.getByText('4786')).toBeVisible();
    expect(screen.getByText('Admin Building, Floor 1')).toBeVisible();
    expect(screen.getByText('15 March 2021')).toBeVisible();
    expect(screen.getByRole('link', { name: 'People & Culture' })).toBeVisible();
    const manager = screen.getByRole('region', { name: 'Reports to' });
    expect(within(manager).getByRole('link', { name: /Jordan Blake/ })).toHaveAttribute(
      'href',
      '/w/acme/directory/m1',
    );
    const reports = screen.getByRole('region', { name: 'Direct reports' });
    expect(within(reports).getAllByRole('link')).toHaveLength(2);
    expect(within(reports).getByRole('link', { name: /Amara Tanaka/ })).toHaveAttribute(
      'href',
      '/w/acme/directory/941ae404-706f-4894-8fa3-c8bb945de8cd',
    );
  });

  it('an unknown person shows "We couldn\'t find that person." with a link back', async () => {
    renderRoute('/w/acme/directory/nope', {
      session: signedIn,
      handlers: [http.get('/api/v1/directory/:id', () => problem(404, 'NOT_FOUND'))],
    });
    expect(await screen.findByText("We couldn't find that person.")).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to the directory' })).toHaveAttribute(
      'href',
      '/w/acme/directory',
    );
  });
});
