import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { problem } from '@/test/fixtures';
import { renderRoute } from '@/test/render';
import { server } from '@/test/server';

vi.mock('@/components/bot-check', () => import('@/test/mock-bot-check'));

const availability = (reason: 'invalid' | 'reserved' | 'taken' | null) =>
  http.get('/api/v1/signup/workspace-availability', ({ request }) => {
    const workspace = new URL(request.url).searchParams.get('workspace') ?? '';
    return HttpResponse.json({ workspace, available: reason === null, reason });
  });

async function fillForm() {
  await userEvent.type(screen.getByLabelText('Organisation name'), 'Acme Health');
  await userEvent.type(screen.getByLabelText('Workspace name'), 'acme-health');
  await userEvent.click(screen.getByLabelText('Healthcare'));
  await userEvent.type(screen.getByLabelText('Your name'), 'Sam Rivera');
  await userEvent.type(screen.getByLabelText('Work email'), 'sam@acme.test');
  await userEvent.type(screen.getByLabelText('Password'), 'a-long-password');
}

describe('sign-up', () => {
  it('checks the workspace name as you type', async () => {
    server.use(availability(null));
    renderRoute('/signup', { session: null });
    await userEvent.type(screen.getByLabelText('Workspace name'), 'acme-health');
    expect(await screen.findByText('acme-health is free.')).toBeVisible();
  });

  it.each([
    ['taken', 'That name is taken. Try another.'],
    ['reserved', 'That name is reserved. Try another.'],
    ['invalid', 'Use 3–32 lowercase letters, digits and single hyphens.'],
  ] as const)('a %s name says so', async (reason, message) => {
    server.use(availability(reason));
    renderRoute('/signup', { session: null });
    await userEvent.type(screen.getByLabelText('Workspace name'), 'admin');
    expect(await screen.findByText(message)).toBeVisible();
  });

  it('offers the four templates Company, Healthcare, Education and Other, Company selected', () => {
    renderRoute('/signup', { session: null });
    expect(screen.getByLabelText('Company')).toBeChecked();
    for (const name of ['Healthcare', 'Education', 'Other']) {
      expect(screen.getByLabelText(name)).not.toBeChecked();
    }
  });

  it('submits nothing until the bot check is complete, then posts every field with turnstileToken and opens /signup/check-email', async () => {
    let body: unknown;
    server.use(
      availability(null),
      http.post('/api/v1/signup', async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 202 });
      }),
    );
    const { router } = renderRoute('/signup', { session: null });
    await fillForm();
    await userEvent.click(screen.getByRole('button', { name: 'Create workspace' }));
    expect(await screen.findByText('Complete the bot check.')).toBeVisible();
    expect(body).toBeUndefined();

    await userEvent.click(screen.getByRole('button', { name: 'Complete bot check' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create workspace' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/signup/check-email');
    });
    expect(body).toEqual({
      organizationName: 'Acme Health',
      workspace: 'acme-health',
      template: 'healthcare',
      fullName: 'Sam Rivera',
      email: 'sam@acme.test',
      password: 'a-long-password',
      turnstileToken: 'test-token',
    });
    expect(router.state.location.state).toEqual({
      workspace: 'acme-health',
      email: 'sam@acme.test',
    });
  });

  it('WORKSPACE_TAKEN shows at the workspace field; field errors show at their fields', async () => {
    let calls = 0;
    server.use(
      availability(null),
      http.post('/api/v1/signup', () => {
        calls += 1;
        return calls === 1
          ? problem(409, 'WORKSPACE_TAKEN')
          : problem(400, 'VALIDATION_FAILED', {
              errors: [{ path: 'email', message: 'Must be a valid email address' }],
            });
      }),
    );
    renderRoute('/signup', { session: null });
    await fillForm();
    await userEvent.click(screen.getByRole('button', { name: 'Complete bot check' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create workspace' }));
    expect(await screen.findByText('That name is taken. Try another.')).toBeVisible();
    expect(screen.getByLabelText('Workspace name')).toHaveAttribute('aria-invalid', 'true');

    await userEvent.click(screen.getByRole('button', { name: 'Complete bot check' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create workspace' }));
    expect(await screen.findByText('Must be a valid email address')).toBeVisible();
  });

  it('a used bot check is asked for again after a failed submit', async () => {
    server.use(
      availability(null),
      http.post('/api/v1/signup', () => problem(409, 'WORKSPACE_TAKEN')),
    );
    renderRoute('/signup', { session: null });
    await fillForm();
    await userEvent.click(screen.getByRole('button', { name: 'Complete bot check' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create workspace' }));
    await screen.findByText('That name is taken. Try another.');
    await userEvent.clear(screen.getByLabelText('Workspace name'));
    await userEvent.type(screen.getByLabelText('Workspace name'), 'acme-health-2');
    await userEvent.click(screen.getByRole('button', { name: 'Create workspace' }));
    expect(await screen.findByText('Complete the bot check.')).toBeVisible();
  });

  it('shows an API field problem the form has no field for, rather than hiding it', async () => {
    renderRoute('/signup', {
      session: null,
      handlers: [
        availability(null),
        http.post('/api/v1/signup', () =>
          HttpResponse.json(
            {
              type: 'about:blank',
              title: 'Validation failed',
              status: 422,
              code: 'VALIDATION_FAILED',
              errors: [{ path: 'turnstileToken', message: 'Complete the bot check again.' }],
            },
            { status: 422, headers: { 'Content-Type': 'application/problem+json' } },
          ),
        ),
      ],
    });
    await fillForm();
    await userEvent.click(screen.getByRole('button', { name: 'Complete bot check' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create workspace' }));
    expect(await screen.findByText('Complete the bot check again.')).toBeVisible();
  });
});
