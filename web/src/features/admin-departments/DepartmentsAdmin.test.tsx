import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { contractFixture } from '@/test/contracts';
import { acme, admin, problem } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const session = { user: admin, organization: acme };

interface Link {
  id: string;
  label: string;
  url: string;
  position: number;
}
interface Person {
  id: string;
  fullName: string;
  jobTitle: string;
  avatarUrl: string | null;
}
interface Detail {
  id: string;
  name: string;
  slug: string;
  description: string;
  memberCount: number;
  head: Person | null;
  members: Person[];
  links: Link[];
}

const grace: Person = {
  id: '5b0f3c7e-1111-4111-8111-000000000001',
  fullName: 'Grace Okafor',
  jobTitle: 'Director of Nursing',
  avatarUrl: null,
};
const aiko: Person = {
  id: '5b0f3c7e-1111-4111-8111-000000000002',
  fullName: 'Aiko Tanaka',
  jobTitle: 'Registered Nurse',
  avatarUrl: null,
};

function nursing(): Detail {
  return {
    id: 'ad530830-091e-48d0-8f3c-c20651f1871a',
    name: 'Nursing',
    slug: 'nursing',
    description: 'Ward and theatre nursing.',
    memberCount: 2,
    head: grace,
    members: [aiko, grace],
    links: [
      {
        id: 'a0000000-0000-4000-8000-000000000001',
        label: 'Rota',
        url: 'https://rota.example.org',
        position: 0,
      },
      {
        id: 'a0000000-0000-4000-8000-000000000002',
        label: 'Policies',
        url: 'https://policies.example.org',
        position: 1,
      },
    ],
  };
}

/** Serves one department and applies the admin's changes to it, like the API. */
function serve(dept: Detail, log: string[] = []) {
  const find = (id: string) => dept.links.find((l) => l.id === id)!;
  return [
    http.get('/api/v1/departments/:slug', () => HttpResponse.json(dept)),
    http.patch('/api/v1/admin/departments/:id', async ({ request }) => {
      const body = (await request.json()) as {
        name?: string;
        description?: string;
        headUserId?: string | null;
      };
      log.push(`PATCH dept ${JSON.stringify(body)}`);
      if (body.name !== undefined) dept.name = body.name;
      if (body.description !== undefined) dept.description = body.description;
      if (body.headUserId !== undefined) {
        dept.head = dept.members.find((m) => m.id === body.headUserId) ?? null;
      }
      return HttpResponse.json(dept);
    }),
    http.post('/api/v1/admin/departments/:id/links', async ({ request }) => {
      const body = (await request.json()) as Omit<Link, 'id'>;
      log.push(`POST link ${JSON.stringify(body)}`);
      const link = { id: 'a0000000-0000-4000-8000-000000000003', ...body };
      dept.links.push(link);
      return HttpResponse.json(link, { status: 201 });
    }),
    http.patch('/api/v1/admin/departments/:id/links/:linkId', async ({ request, params }) => {
      const body = (await request.json()) as Partial<Link>;
      log.push(`PATCH ${find(params.linkId as string).label} ${JSON.stringify(body)}`);
      Object.assign(find(params.linkId as string), body);
      return HttpResponse.json(find(params.linkId as string));
    }),
    http.delete('/api/v1/admin/departments/:id/links/:linkId', ({ params }) => {
      log.push(`DELETE ${find(params.linkId as string).label}`);
      dept.links = dept.links.filter((l) => l.id !== params.linkId);
      return new HttpResponse(null, { status: 204 });
    }),
  ];
}

/** The quick link labels in the order the admin list shows them. */
function linkOrder(section: HTMLElement): string[] {
  const list = within(section).getByRole('list', { name: 'Links in order' });
  return within(list)
    .getAllByRole('listitem')
    .map((item) => item.querySelector('strong')?.textContent ?? '');
}

describe('admin departments', () => {
  it('lists departments with member counts and heads; New department creates one (DEPARTMENT_EXISTS shows its message)', async () => {
    const list = contractFixture('departments') as { items: { name: string }[] };
    let posted: unknown = null;
    let attempts = 0;
    renderRoute('/w/acme/admin/departments', {
      session,
      handlers: [
        http.get('/api/v1/departments', () => HttpResponse.json(list)),
        http.post('/api/v1/admin/departments', async ({ request }) => {
          attempts += 1;
          if (attempts === 1) {
            return problem(409, 'DEPARTMENT_EXISTS', {
              detail: 'A department with this name already exists',
            });
          }
          posted = await request.json();
          const created = {
            id: 'c0000000-0000-4000-8000-000000000001',
            name: 'Theatres',
            slug: 'theatres',
            description: 'Operating theatres.',
            memberCount: 0,
            head: null,
          };
          list.items.push(created);
          return HttpResponse.json(created, { status: 201 });
        }),
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Departments' })).toBeVisible();
    const table = await screen.findByRole('table', { name: 'Departments' });
    const facilities = within(table).getByRole('link', { name: 'Facilities' }).closest('tr')!;
    expect(within(facilities).getByText('7')).toBeVisible();
    expect(within(facilities).getByText('Anders Nakamura')).toBeVisible();
    expect(within(table).getByRole('link', { name: 'Facilities' })).toHaveAttribute(
      'href',
      '/w/acme/admin/departments/facilities',
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'New department' }));
    const dialog = await screen.findByRole('dialog', { name: 'New department' });
    await user.type(within(dialog).getByLabelText('Name'), 'Theatres');
    await user.type(within(dialog).getByLabelText('Description'), 'Operating theatres.');
    await user.click(within(dialog).getByRole('button', { name: 'Create department' }));
    expect(
      await within(dialog).findByText('A department with this name already exists'),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Create department' }));
    expect(await screen.findByRole('link', { name: 'Theatres' })).toBeVisible();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(posted).toEqual({ name: 'Theatres', description: 'Operating theatres.' });
  });

  it('the department page edits name, description and head (chosen from its members), and the public department page shows it without a reload', async () => {
    const dept = nursing();
    const log: string[] = [];
    const { router } = renderRoute('/w/acme/admin/departments/nursing', {
      session,
      handlers: serve(dept, log),
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Nursing' })).toBeVisible();
    const user = userEvent.setup();
    const name = screen.getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Nursing & Midwifery');
    const description = screen.getByLabelText('Description');
    await user.clear(description);
    await user.type(description, 'Wards, theatres and maternity.');
    const head = screen.getByLabelText('Head of department');
    expect(
      within(head)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['No head', 'Aiko Tanaka', 'Grace Okafor']);
    await user.selectOptions(head, 'Aiko Tanaka');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Changes saved.')).toBeVisible();
    expect(log).toEqual([
      `PATCH dept ${JSON.stringify({ name: 'Nursing & Midwifery', description: 'Wards, theatres and maternity.', headUserId: aiko.id })}`,
    ]);

    await router.navigate('/w/acme/departments/nursing');
    expect(await screen.findByRole('heading', { level: 2, name: 'People' })).toBeVisible();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Nursing & Midwifery' }),
    ).toBeVisible();
    expect(screen.getByText('Wards, theatres and maternity.')).toBeVisible();
    const aikoRow = screen.getByRole('link', { name: /Aiko Tanaka/ }).closest('li')!;
    expect(within(aikoRow).getByText('Head of department')).toBeVisible();
  });

  it.each([
    ['DEPARTMENT_NOT_EMPTY', 'Move or remove the department members first'],
    ['DEPARTMENT_HAS_POSTS', 'Move or delete the posts meant for this department first'],
    ['DEPARTMENT_HAS_DOCUMENTS', "Move or delete this department's folders first"],
  ])('Delete asks to confirm; %s shows its message in the dialog', async (code, detail) => {
    renderRoute('/w/acme/admin/departments/nursing', {
      session,
      handlers: [
        ...serve(nursing()),
        http.delete('/api/v1/admin/departments/:id', () => problem(409, code, { detail })),
      ],
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Delete department' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete Nursing?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete department' }));
    expect(await within(dialog).findByText(detail)).toBeVisible();
  });

  it('a department with no one in it is deleted and the list no longer shows it', async () => {
    const dept = { ...nursing(), memberCount: 0, members: [], head: null };
    let deleted = false;
    const { router } = renderRoute('/w/acme/admin/departments/nursing', {
      session,
      handlers: [
        ...serve(dept),
        http.delete('/api/v1/admin/departments/:id', () => {
          deleted = true;
          return new HttpResponse(null, { status: 204 });
        }),
      ],
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Delete department' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete Nursing?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete department' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/admin/departments');
    });
    expect(deleted).toBe(true);
    expect(await screen.findByText('Nursing deleted.')).toBeVisible();
  });

  it('quick links: add (label, https URL), edit, move up or down (position), delete; a javascript: URL is refused in the form', async () => {
    const dept = nursing();
    const log: string[] = [];
    renderRoute('/w/acme/admin/departments/nursing', { session, handlers: serve(dept, log) });
    const user = userEvent.setup();
    const section = await screen.findByRole('region', { name: 'Quick links' });

    const add = within(section).getByRole('form', { name: 'Add a link' });
    await user.type(within(add).getByLabelText('Label'), 'Bad');
    await user.type(within(add).getByLabelText('URL'), 'javascript:alert(1)');
    await user.click(within(add).getByRole('button', { name: 'Add link' }));
    expect(
      await within(add).findByText('Use a link that starts with https:// or http://.'),
    ).toBeVisible();
    expect(log).toEqual([]);

    await user.clear(within(add).getByLabelText('Label'));
    await user.type(within(add).getByLabelText('Label'), 'Handbook');
    await user.clear(within(add).getByLabelText('URL'));
    await user.type(within(add).getByLabelText('URL'), 'https://handbook.example.org');
    await user.click(within(add).getByRole('button', { name: 'Add link' }));
    await waitFor(() => {
      expect(linkOrder(section)).toEqual(['Rota', 'Policies', 'Handbook']);
    });
    expect(log.at(-1)).toBe(
      `POST link ${JSON.stringify({ label: 'Handbook', url: 'https://handbook.example.org', position: 2 })}`,
    );
    expect(within(add).getByLabelText('Label')).toHaveValue('');

    await user.click(within(section).getByRole('button', { name: 'Edit Rota' }));
    const edit = await screen.findByRole('dialog', { name: 'Edit link' });
    const label = within(edit).getByLabelText('Label');
    await user.clear(label);
    await user.type(label, 'Ward rota');
    await user.click(within(edit).getByRole('button', { name: 'Save link' }));
    await waitFor(() => {
      expect(linkOrder(section)).toEqual(['Ward rota', 'Policies', 'Handbook']);
    });
    expect(log.at(-1)).toBe(
      `PATCH Rota ${JSON.stringify({ label: 'Ward rota', url: 'https://rota.example.org' })}`,
    );

    log.length = 0;
    await user.click(within(section).getByRole('button', { name: 'Move Handbook up' }));
    await waitFor(() => {
      expect(log).toEqual([
        `PATCH Handbook ${JSON.stringify({ position: 1 })}`,
        `PATCH Policies ${JSON.stringify({ position: 2 })}`,
      ]);
    });
    await waitFor(() => {
      expect(linkOrder(section)).toEqual(['Ward rota', 'Handbook', 'Policies']);
    });
    expect(within(section).getByRole('button', { name: 'Move Ward rota up' })).toBeDisabled();
    expect(within(section).getByRole('button', { name: 'Move Policies down' })).toBeDisabled();

    log.length = 0;
    await user.click(within(section).getByRole('button', { name: 'Move Ward rota down' }));
    await waitFor(() => {
      expect(log).toEqual([
        `PATCH Ward rota ${JSON.stringify({ position: 1 })}`,
        `PATCH Handbook ${JSON.stringify({ position: 0 })}`,
      ]);
    });

    await user.click(within(section).getByRole('button', { name: 'Delete Policies' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete the link "Policies"?' });
    await user.click(within(confirm).getByRole('button', { name: 'Delete link' }));
    await waitFor(() => {
      expect(linkOrder(section)).toEqual(['Handbook', 'Ward rota']);
    });
    expect(log.at(-1)).toBe('DELETE Policies');
  });

  it('both move buttons wait while a move is saving', async () => {
    const dept = nursing();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    renderRoute('/w/acme/admin/departments/nursing', {
      session,
      handlers: [
        http.patch('/api/v1/admin/departments/:id/links/:linkId', async () => {
          await gate;
          return HttpResponse.json(dept.links[0]);
        }),
        ...serve(dept),
      ],
    });
    const user = userEvent.setup();
    const section = await screen.findByRole('region', { name: 'Quick links' });
    await user.click(within(section).getByRole('button', { name: 'Move Policies up' }));
    expect(within(section).getByRole('button', { name: 'Move Rota down' })).toBeDisabled();
    expect(within(section).getByRole('button', { name: 'Move Policies down' })).toBeDisabled();
    release();
  });
});
