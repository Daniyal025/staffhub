import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { problem } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

describe('start page', () => {
  it('the start page looks up a workspace name and opens /w/<slug>/login', async () => {
    let asked = '';
    const { router } = renderRoute('/', {
      session: null,
      handlers: [
        http.get('/api/v1/workspaces/:slug', ({ params }) => {
          asked = String(params.slug);
          return HttpResponse.json({ slug: 'acme', name: 'Acme Health' });
        }),
      ],
    });
    await userEvent.type(screen.getByLabelText('Workspace name'), '  Acme ');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/login');
    });
    expect(asked).toBe('acme');
  });

  it('an unknown name shows "There\'s no workspace with that name."', async () => {
    renderRoute('/', {
      session: null,
      handlers: [http.get('/api/v1/workspaces/:slug', () => problem(404, 'WORKSPACE_NOT_FOUND'))],
    });
    await userEvent.type(screen.getByLabelText('Workspace name'), 'nobody-here');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText("There's no workspace with that name.")).toBeVisible();
  });

  it('a name that cannot be a workspace is refused before asking', async () => {
    renderRoute('/', { session: null });
    await userEvent.type(screen.getByLabelText('Workspace name'), 'a!');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(
      await screen.findByText('Use 3–32 lowercase letters, digits and single hyphens.'),
    ).toBeVisible();
  });

  it('the start page links to "Find my workspace", "Create a workspace" and "Try a demo"', () => {
    renderRoute('/', { session: null });
    expect(screen.getByRole('link', { name: 'Find my workspace' })).toHaveAttribute(
      'href',
      '/find-workspace',
    );
    expect(screen.getByRole('link', { name: 'Create a workspace' })).toHaveAttribute(
      'href',
      '/signup',
    );
    expect(screen.getByRole('link', { name: 'Try a demo' })).toHaveAttribute('href', '/try');
  });
});
