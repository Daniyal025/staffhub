import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { contractFixture } from '@/test/contracts';
import { acme, employee, problem } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const signedIn = { user: employee, organization: acme };
interface Dept {
  id: string;
  name: string;
  slug: string;
  memberCount: number;
  head: { fullName: string } | null;
}
const departments = (contractFixture('departments') as { items: Dept[] }).items;

describe('departments', () => {
  it('lists each department with its head and active member count', async () => {
    renderRoute('/w/acme/departments', { session: signedIn });
    expect(await screen.findByRole('heading', { level: 1, name: 'Departments' })).toBeVisible();
    const facilities = departments.find((d) => d.slug === 'facilities')!;
    const link = await screen.findByRole('link', { name: 'Facilities' });
    expect(link).toHaveAttribute('href', '/w/acme/departments/facilities');
    const card = link.closest('li')!;
    expect(within(card).getByText(`Led by ${facilities.head!.fullName}`)).toBeVisible();
    expect(within(card).getByText(`${facilities.memberCount} people`)).toBeVisible();
    expect(screen.getAllByRole('listitem')).toHaveLength(departments.length);
  });
});

describe('department page', () => {
  const detail = {
    id: 'd1',
    name: 'Nursing',
    slug: 'nursing',
    description: 'Ward and theatre nursing.',
    memberCount: 2,
    head: { id: 'h1', fullName: 'Grace Okafor', jobTitle: 'Director of Nursing', avatarUrl: null },
    members: [
      { id: 'h1', fullName: 'Grace Okafor', jobTitle: 'Director of Nursing', avatarUrl: null },
      { id: 'u2', fullName: 'Aiko Tanaka', jobTitle: 'Registered Nurse', avatarUrl: null },
    ],
    links: [
      { id: 'l1', label: 'Rota', url: 'https://rota.example.org', position: 0 },
      { id: 'l2', label: 'Bad link', url: 'javascript:alert(1)', position: 1 },
    ],
  };

  it('lists its members and its quick links; external links open in a new tab', async () => {
    renderRoute('/w/acme/departments/nursing', {
      session: signedIn,
      handlers: [http.get('/api/v1/departments/:slug', () => HttpResponse.json(detail))],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Nursing' })).toBeVisible();
    expect(screen.getByText('Ward and theatre nursing.')).toBeVisible();
    const members = screen.getByRole('region', { name: 'People' });
    expect(within(members).getByRole('link', { name: /Aiko Tanaka/ })).toHaveAttribute(
      'href',
      '/w/acme/directory/u2',
    );
    expect(within(members).getByText('Head of department')).toBeVisible();
    const links = screen.getByRole('region', { name: 'Quick links' });
    const rota = within(links).getByRole('link', { name: /Rota/ });
    expect(rota).toHaveAttribute('href', 'https://rota.example.org');
    expect(rota).toHaveAttribute('target', '_blank');
    expect(rota).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(links).getByText('Bad link').closest('a')).toBeNull();
  });

  it('an unknown department shows "We couldn\'t find that department." with a link back', async () => {
    renderRoute('/w/acme/departments/nope', {
      session: signedIn,
      handlers: [http.get('/api/v1/departments/:slug', () => problem(404, 'NOT_FOUND'))],
    });
    expect(await screen.findByText("We couldn't find that department.")).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to departments' })).toHaveAttribute(
      'href',
      '/w/acme/departments',
    );
  });
});
