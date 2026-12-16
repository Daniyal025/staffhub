import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { contractFixture } from '@/test/contracts';
import { documentItem, folder, version } from '@/test/documents';
import { acme, admin, employee, problem } from '@/test/fixtures';
import { page } from '@/test/leave';
import { renderRoute } from '@/test/render';

const asAdmin = { user: admin, organization: acme };
const NURSING = 'ad530830-091e-48d0-8f3c-c20651f1871a';
const FINANCE = 'cf32947d-0100-41f1-9cc6-2b15d7c3dbf5';

type Folder = Omit<ReturnType<typeof folder>, 'department'> & {
  department: { id: string; name: string } | null;
};
type Doc = ReturnType<typeof documentItem>;

/** A small library that answers like the API and records every write. */
function library() {
  const folders: Folder[] = [
    folder('f-policies', 'Policies', null, 2),
    folder('f-hr', 'HR', 'f-policies', 1),
    folder('f-forms', 'Forms', null, 0),
  ];
  const docs: Doc[] = [
    documentItem('d1', 'Leave policy', { folder: { id: 'f-policies', name: 'Policies' } }),
  ];
  const log: string[] = [];
  const uploads: Record<string, string>[] = [];
  return {
    folders,
    docs,
    log,
    uploads,
    handlers: [
      http.get('/api/v1/documents/folders', () => HttpResponse.json({ items: folders })),
      http.get('/api/v1/documents', ({ request }) => {
        const folderId = new URL(request.url).searchParams.get('folderId');
        return HttpResponse.json(
          page(
            docs.filter(
              (d) =>
                (d.folder as { id: string } | null)?.id === folderId || (!folderId && !d.folder),
            ),
            docs.length,
          ),
        );
      }),
      http.post('/api/v1/admin/documents/folders', async ({ request }) => {
        const body = (await request.json()) as {
          name: string;
          parentId?: string;
          departmentId?: string;
        };
        log.push(`POST ${JSON.stringify(body)}`);
        const created: Folder = {
          ...folder(`f-${body.name.toLowerCase()}`, body.name, body.parentId ?? null, 0),
          department: body.departmentId ? { id: body.departmentId, name: 'Nursing' } : null,
        };
        folders.push(created);
        return HttpResponse.json(created, { status: 201 });
      }),
      http.patch('/api/v1/admin/documents/folders/:id', async ({ request, params }) => {
        const body = (await request.json()) as { name?: string; departmentId?: string | null };
        log.push(`PATCH ${String(params.id)} ${JSON.stringify(body)}`);
        const found = folders.find((f) => f.id === params.id)!;
        if (body.name) found.name = body.name;
        if (body.departmentId !== undefined) {
          found.department = body.departmentId ? { id: body.departmentId, name: 'Finance' } : null;
        }
        return HttpResponse.json(found);
      }),
      http.delete('/api/v1/admin/documents/folders/:id', ({ params }) => {
        const found = folders.find((f) => f.id === params.id)!;
        if (found.documentCount > 0 || folders.some((f) => f.parentId === found.id)) {
          return problem(409, 'FOLDER_NOT_EMPTY', {
            detail: 'Move or delete what is inside this folder first',
          });
        }
        log.push(`DELETE ${String(params.id)}`);
        folders.splice(folders.indexOf(found), 1);
        return new HttpResponse(null, { status: 204 });
      }),
      http.post('/api/v1/admin/documents', async ({ request }) => {
        const form = await request.formData();
        const file = form.get('file') as File;
        // jsdom's File loses its name on the wire (it arrives as "blob"), so match by contents.
        const fields: Record<string, string> = { type: file.type, contents: await file.text() };
        for (const key of ['title', 'description', 'folderId']) {
          const value = form.get(key);
          if (typeof value === 'string') fields[key] = value;
        }
        uploads.push(fields);
        const target = folders.find((f) => f.id === fields.folderId);
        const created = documentItem(`d${String(docs.length + 1)}`, fields.title!, {
          description: fields.description ?? '',
          folder: target ? { id: target.id, name: target.name } : null,
          current: version('v-new', 1, `${fields.title!}.pdf`),
        });
        docs.push(created);
        return HttpResponse.json({ ...created, versions: [created.current] }, { status: 201 });
      }),
    ],
  };
}

const treeLink = (name: string) =>
  within(screen.getByRole('navigation', { name: 'Folders' })).getByRole('link', {
    name: new RegExp(`^${name},`),
  });

describe('documents admin', () => {
  it('creates a folder at the top level or inside the selected one, optionally for one department; FOLDER_EXISTS shows its message', async () => {
    const lib = library();
    let refused = false;
    const { router } = renderRoute('/w/acme/admin/documents', {
      session: asAdmin,
      handlers: [
        http.post('/api/v1/admin/documents/folders', () => {
          if (refused) return undefined;
          refused = true;
          return problem(409, 'FOLDER_EXISTS', {
            detail: 'A folder with this name is already here',
          });
        }),
        ...lib.handlers,
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Documents' })).toBeVisible();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'New folder' }));
    let dialog = await screen.findByRole('dialog', { name: 'New folder' });
    expect(within(dialog).getByText('It goes at the top level.')).toBeVisible();
    await user.type(within(dialog).getByLabelText('Name'), 'Rotas');
    await waitFor(() => {
      expect(within(dialog).getByRole('option', { name: 'Nursing' })).toBeInTheDocument();
    });
    await user.selectOptions(within(dialog).getByLabelText('Who can see it'), 'Nursing');
    await user.click(within(dialog).getByRole('button', { name: 'Create folder' }));
    expect(
      await within(dialog).findByText('A folder with this name is already here'),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Create folder' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(await screen.findByRole('link', { name: /^Rotas,/ })).toBeVisible();

    await user.click(treeLink('Policies'));
    await waitFor(() => {
      expect(router.state.location.search).toBe('?folder=f-policies');
    });
    await user.click(screen.getByRole('button', { name: 'New folder' }));
    dialog = await screen.findByRole('dialog', { name: 'New folder' });
    expect(within(dialog).getByText('It goes inside Policies.')).toBeVisible();
    expect(within(dialog).queryByLabelText('Who can see it')).toBeNull();
    await user.type(within(dialog).getByLabelText('Name'), 'Templates');
    await user.click(within(dialog).getByRole('button', { name: 'Create folder' }));
    await waitFor(() => {
      expect(lib.log).toEqual([
        `POST ${JSON.stringify({ name: 'Rotas', departmentId: NURSING })}`,
        `POST ${JSON.stringify({ name: 'Templates', parentId: 'f-policies' })}`,
      ]);
    });
  });

  it('renames a folder or changes its department; deletes an empty folder (confirm); FOLDER_NOT_EMPTY shows its message', async () => {
    const lib = library();
    const { router } = renderRoute('/w/acme/admin/documents?folder=f-forms', {
      session: asAdmin,
      handlers: lib.handlers,
    });
    expect(await screen.findByRole('heading', { level: 2, name: 'Forms' })).toBeVisible();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit folder' }));
    const edit = await screen.findByRole('dialog', { name: 'Edit Forms' });
    const name = within(edit).getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Forms and templates');
    await waitFor(() => {
      expect(within(edit).getByRole('option', { name: 'Finance' })).toBeInTheDocument();
    });
    await user.selectOptions(within(edit).getByLabelText('Who can see it'), 'Finance');
    await user.click(within(edit).getByRole('button', { name: 'Save changes' }));
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Forms and templates' }),
    ).toBeVisible();
    expect(lib.log).toEqual([
      `PATCH f-forms ${JSON.stringify({ name: 'Forms and templates', departmentId: FINANCE })}`,
    ]);

    await user.click(screen.getByRole('button', { name: 'Delete folder' }));
    let confirm = await screen.findByRole('dialog', {
      name: 'Delete the folder "Forms and templates"?',
    });
    await user.click(within(confirm).getByRole('button', { name: 'Delete folder' }));
    await waitFor(() => {
      expect(router.state.location.search).toBe('');
    });
    expect(lib.log.at(-1)).toBe('DELETE f-forms');

    await user.click(await screen.findByRole('link', { name: /^Policies,/ }));
    await user.click(await screen.findByRole('button', { name: 'Delete folder' }));
    confirm = await screen.findByRole('dialog', { name: 'Delete the folder "Policies"?' });
    await user.click(within(confirm).getByRole('button', { name: 'Delete folder' }));
    expect(
      await within(confirm).findByText('Move or delete what is inside this folder first'),
    ).toBeVisible();
  });

  it('uploads a document (file, title, description, folder) and it appears in the library without a reload', async () => {
    const lib = library();
    const { queryClient } = renderRoute('/w/acme/admin/documents?folder=f-policies', {
      session: asAdmin,
      handlers: lib.handlers,
    });
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    expect(await screen.findByRole('link', { name: 'Leave policy' })).toBeVisible();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Upload a document' }));
    const dialog = await screen.findByRole('dialog', { name: 'Upload a document' });
    await user.upload(
      within(dialog).getByLabelText('Choose a file'),
      new File(['pdf'], 'Night rota guide.pdf', { type: 'application/pdf' }),
    );
    // The title starts as the file's name without its extension.
    expect(within(dialog).getByLabelText('Title')).toHaveValue('Night rota guide');
    await user.type(within(dialog).getByLabelText('Description'), 'Who covers nights.');
    expect(within(dialog).getByLabelText('Folder')).toHaveValue('f-policies');
    await user.selectOptions(within(dialog).getByLabelText('Folder'), 'f-hr');
    await user.click(within(dialog).getByRole('button', { name: 'Upload document' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(lib.uploads).toEqual([
      {
        type: 'application/pdf',
        contents: 'pdf',
        title: 'Night rota guide',
        description: 'Who covers nights.',
        folderId: 'f-hr',
      },
    ]);
    await user.click(treeLink('HR'));
    expect(await screen.findByRole('link', { name: 'Night rota guide' })).toBeVisible();
    const keys = invalidate.mock.calls.map(([f]) => JSON.stringify(f?.queryKey));
    expect(keys).toEqual(
      expect.arrayContaining(['["folders"]', '["documents"]', '["admin","dashboard"]']),
    );
  });

  it('STORAGE_QUOTA_EXCEEDED, FILE_TOO_LARGE and UNSUPPORTED_FILE_TYPE show the API message and keep the dialog filled', async () => {
    const lib = library();
    const answers = [
      problem(413, 'STORAGE_QUOTA_EXCEEDED', {
        detail: 'This workspace has used its 500 MB of storage',
      }),
      problem(413, 'FILE_TOO_LARGE', { detail: 'The file must be 20 MB or smaller' }),
      problem(415, 'UNSUPPORTED_FILE_TYPE', {
        detail: 'The file type is not allowed',
      }),
    ];
    renderRoute('/w/acme/admin/documents', {
      session: asAdmin,
      handlers: [http.post('/api/v1/admin/documents', () => answers.shift()), ...lib.handlers],
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Upload a document' }));
    const dialog = await screen.findByRole('dialog', { name: 'Upload a document' });
    await user.upload(
      within(dialog).getByLabelText('Choose a file'),
      new File(['x'], 'big.pdf', { type: 'application/pdf' }),
    );
    await user.type(within(dialog).getByLabelText('Description'), 'Kept');
    for (const message of [
      'This workspace has used its 500 MB of storage',
      'The file must be 20 MB or smaller',
      // The app words this one itself.
      'Upload a PDF, Word, Excel, PowerPoint, PNG, JPEG or WebP file.',
    ]) {
      await user.click(within(dialog).getByRole('button', { name: 'Upload document' }));
      expect(await within(dialog).findByText(message)).toBeVisible();
      expect(within(dialog).getByLabelText('Title')).toHaveValue('big');
      expect(within(dialog).getByLabelText('Description')).toHaveValue('Kept');
      expect(within(dialog).getByText('big.pdf', { exact: false })).toBeVisible();
    }
  });

  it('the page shows storage used: "120 MB of 500 MB used"', async () => {
    const lib = library();
    const dashboard = contractFixture('admin-dashboard') as Record<string, unknown>;
    renderRoute('/w/acme/admin/documents', {
      session: asAdmin,
      handlers: [
        http.get('/api/v1/admin/dashboard', () =>
          HttpResponse.json({
            ...dashboard,
            storage: { usedBytes: 120 * 1024 * 1024, quotaBytes: 500 * 1024 * 1024 },
          }),
        ),
        ...lib.handlers,
      ],
    });
    expect(await screen.findByText('120 MB of 500 MB used')).toBeVisible();
  });
});

describe('document page for admins', () => {
  function serveDocument() {
    const versions = [version('v1', 1, 'leave-policy.pdf')];
    const state = {
      ...documentItem('d1', 'Leave policy', { current: versions[0] }),
      versions,
    } as Record<string, unknown> & { versions: ReturnType<typeof version>[] };
    const log: string[] = [];
    return {
      log,
      handlers: [
        http.get('/api/v1/documents/folders', () =>
          HttpResponse.json({
            items: [folder('f-policies', 'Policies', null, 1), folder('f-forms', 'Forms', null, 0)],
          }),
        ),
        http.get('/api/v1/documents/:id', () => HttpResponse.json(state)),
        http.patch('/api/v1/admin/documents/:id', async ({ request }) => {
          const body = (await request.json()) as Record<string, unknown>;
          log.push(`PATCH ${JSON.stringify(body)}`);
          Object.assign(state, body);
          if (body.folderId) state.folder = { id: body.folderId, name: 'Forms' };
          return HttpResponse.json(state);
        }),
        http.post('/api/v1/admin/documents/:id/versions', async ({ request }) => {
          const file = (await request.formData()).get('file') as File;
          log.push(`VERSION ${await file.text()}`);
          const next = version('v2', 2, 'leave-policy-2027.pdf');
          state.versions = [next, ...state.versions];
          state.current = next;
          return HttpResponse.json(state, { status: 201 });
        }),
        http.delete('/api/v1/admin/documents/:id', () => {
          log.push('DELETE');
          return new HttpResponse(null, { status: 204 });
        }),
      ],
    };
  }

  it('on a document an admin edits title and description, moves it to another folder, uploads a new version, or deletes it (confirm)', async () => {
    const server = serveDocument();
    const { router } = renderRoute('/w/acme/documents/d1', {
      session: asAdmin,
      handlers: server.handlers,
    });
    const panel = await screen.findByRole('region', { name: 'Manage this document' });
    const user = userEvent.setup();
    const title = within(panel).getByLabelText('Title');
    await user.clear(title);
    await user.type(title, 'Annual leave policy');
    await waitFor(() => {
      expect(within(panel).getByRole('option', { name: 'Forms' })).toBeInTheDocument();
    });
    await user.selectOptions(within(panel).getByLabelText('Folder'), 'f-forms');
    await user.click(within(panel).getByRole('button', { name: 'Save changes' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Annual leave policy' }),
    ).toBeVisible();
    expect(server.log).toEqual([
      `PATCH ${JSON.stringify({ title: 'Annual leave policy', folderId: 'f-forms' })}`,
    ]);

    await user.upload(
      within(panel).getByLabelText('Upload a new version'),
      new File(['second edition'], 'leave-policy-2027.pdf', { type: 'application/pdf' }),
    );
    expect(await screen.findByText('Version 2')).toBeVisible();
    expect(server.log.at(-1)).toBe('VERSION second edition');

    await user.click(within(panel).getByRole('button', { name: 'Delete document' }));
    const confirm = await screen.findByRole('dialog', {
      name: 'Delete "Annual leave policy"?',
    });
    await user.click(within(confirm).getByRole('button', { name: 'Delete document' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/documents');
    });
    expect(router.state.location.search).toBe('?folder=f-forms');
    expect(server.log.at(-1)).toBe('DELETE');
  });

  it('an employee sees no admin controls on a document', async () => {
    const server = serveDocument();
    renderRoute('/w/acme/documents/d1', {
      session: { user: employee, organization: acme },
      handlers: server.handlers,
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Leave policy' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Manage this document' })).toBeNull();
  });
});
