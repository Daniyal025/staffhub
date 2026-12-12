import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { PublicUser } from '@/api/types';
import { acme, employee, owner, problem, sessionFor } from '@/test/fixtures';
import { renderRoute } from '@/test/render';

const signedIn = { user: employee, organization: acme };
const workspaceLookups = [
  http.get('/api/v1/organization', () => HttpResponse.json(acme)),
  http.get('/api/v1/workspaces/:slug', () =>
    HttpResponse.json({ slug: 'acme', name: 'Acme Health' }),
  ),
];

const profile = (overrides: Record<string, unknown> = {}) => ({
  id: employee.id,
  fullName: employee.fullName,
  jobTitle: employee.jobTitle,
  avatarUrl: null,
  email: employee.email,
  departmentId: employee.departmentId,
  departmentName: 'IT Services',
  phone: null,
  extension: null,
  location: null,
  hiredOn: '2024-03-01',
  manager: null,
  directReports: [],
  ...overrides,
});

const profileHandler = (overrides: Record<string, unknown> = {}) =>
  http.get('/api/v1/directory/:id', () => HttpResponse.json(profile(overrides)));

describe('your profile', () => {
  it('shows your name, job title, department and email, and edits phone, extension and location', async () => {
    let body: unknown;
    renderRoute('/w/acme/profile', {
      session: signedIn,
      handlers: [
        ...workspaceLookups,
        profileHandler({ location: 'Floor 2' }),
        http.patch('/api/v1/me/profile', async ({ request }) => {
          body = await request.json();
          return HttpResponse.json(
            profile({ phone: '+44 20 7946 0000', extension: '4321', location: 'Floor 3' }),
          );
        }),
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Your profile' })).toBeVisible();
    const about = await screen.findByRole('region', { name: 'About you' });
    expect(within(about).getByText('Sam Rivera')).toBeVisible();
    expect(within(about).getByText('Service Desk Analyst')).toBeVisible();
    expect(within(about).getByText('IT Services')).toBeVisible();
    expect(within(about).getByText('sam@acme.test')).toBeVisible();

    const location = await screen.findByLabelText('Location');
    expect(location).toHaveValue('Floor 2');
    await userEvent.type(screen.getByLabelText('Phone'), '+44 20 7946 0000');
    await userEvent.type(screen.getByLabelText('Extension'), '4321');
    await userEvent.clear(location);
    await userEvent.type(location, 'Floor 3');
    await userEvent.click(screen.getByRole('button', { name: 'Save contact details' }));
    expect(await screen.findByText('Contact details saved.')).toBeVisible();
    expect(body).toEqual({ phone: '+44 20 7946 0000', extension: '4321', location: 'Floor 3' });
  });

  it('refuses an extension with letters before sending', async () => {
    let sent = false;
    renderRoute('/w/acme/profile', {
      session: signedIn,
      handlers: [
        ...workspaceLookups,
        profileHandler(),
        http.patch('/api/v1/me/profile', () => {
          sent = true;
          return HttpResponse.json(profile());
        }),
      ],
    });
    await userEvent.type(await screen.findByLabelText('Extension'), '12a');
    await userEvent.click(screen.getByRole('button', { name: 'Save contact details' }));
    expect(await screen.findByText('Use digits only.')).toBeVisible();
    expect(sent).toBe(false);
  });

  it('uploads an avatar in the avatar field and removes it; the signed-in user updates without a reload', async () => {
    let me: PublicUser = employee;
    let received: string | null = null;
    renderRoute('/w/acme/profile', {
      session: signedIn,
      handlers: [
        ...workspaceLookups,
        profileHandler(),
        http.get('/api/v1/auth/me', () => HttpResponse.json({ user: me })),
        http.put('/api/v1/me/avatar', async ({ request }) => {
          const file = (await request.formData()).get('avatar');
          received = file && typeof file !== 'string' ? await file.text() : null;
          me = { ...employee, avatarUrl: '/files/avatar.png?sig=1' };
          return HttpResponse.json({ avatarUrl: '/files/avatar.png?sig=1' });
        }),
        http.delete('/api/v1/me/avatar', () => {
          me = employee;
          return new HttpResponse(null, { status: 204 });
        }),
      ],
    });
    const photo = await screen.findByRole('region', { name: 'Photo' });
    expect(within(photo).queryByRole('button', { name: 'Remove photo' })).toBeNull();
    const file = new File(['PNGDATA'], 'me.png', { type: 'image/png' });
    await userEvent.upload(within(photo).getByLabelText('Choose a photo'), file);
    expect(await within(photo).findByRole('button', { name: 'Remove photo' })).toBeVisible();
    expect(received).toBe('PNGDATA');

    await userEvent.click(within(photo).getByRole('button', { name: 'Remove photo' }));
    await waitFor(() => {
      expect(within(photo).queryByRole('button', { name: 'Remove photo' })).toBeNull();
    });
  });

  it('change password posts both passwords, keeps the new session and says other devices are signed out', async () => {
    let body: unknown;
    let lastAuth: string | null = null;
    renderRoute('/w/acme/profile', {
      session: signedIn,
      handlers: [
        ...workspaceLookups,
        http.get('/api/v1/directory/:id', ({ request }) => {
          lastAuth = request.headers.get('Authorization');
          return HttpResponse.json(profile());
        }),
        http.post('/api/v1/auth/change-password', async ({ request }) => {
          body = await request.json();
          return HttpResponse.json(sessionFor(employee, 'after-change'));
        }),
      ],
    });
    const form = await screen.findByRole('form', { name: 'Change password' });
    await userEvent.type(within(form).getByLabelText('Current password'), 'old-password-1');
    await userEvent.type(within(form).getByLabelText('New password'), 'a-much-longer-one-2');
    await userEvent.click(within(form).getByRole('button', { name: 'Change password' }));
    expect(
      await screen.findByText('Password changed. Other devices are signed out.'),
    ).toBeVisible();
    expect(body).toEqual({ currentPassword: 'old-password-1', newPassword: 'a-much-longer-one-2' });
    await waitFor(() => {
      expect(lastAuth).toBe('Bearer after-change');
    });
    expect(within(form).getByLabelText('Current password')).toHaveValue('');
  });

  it('a wrong current password shows the PASSWORD_INCORRECT message', async () => {
    renderRoute('/w/acme/profile', {
      session: signedIn,
      handlers: [
        ...workspaceLookups,
        profileHandler(),
        http.post('/api/v1/auth/change-password', () => problem(403, 'PASSWORD_INCORRECT')),
      ],
    });
    const form = await screen.findByRole('form', { name: 'Change password' });
    await userEvent.type(within(form).getByLabelText('Current password'), 'wrong');
    await userEvent.type(within(form).getByLabelText('New password'), 'a-much-longer-one-2');
    await userEvent.click(within(form).getByRole('button', { name: 'Change password' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent("That password isn't right.");
  });

  it('"Sign out everywhere" posts logout-all and lands on the sign-in page', async () => {
    let called = false;
    const { router } = renderRoute('/w/acme/profile', {
      session: signedIn,
      handlers: [
        ...workspaceLookups,
        profileHandler(),
        http.post('/api/v1/auth/logout-all', () => {
          called = true;
          return new HttpResponse(null, { status: 204 });
        }),
      ],
    });
    const sessions = await screen.findByRole('region', { name: 'Signed-in devices' });
    await userEvent.click(within(sessions).getByRole('button', { name: 'Sign out everywhere' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/login');
    });
    expect(called).toBe(true);
  });

  it('delete my account asks for the password in a dialog, sends it, signs out and says so', async () => {
    let body: unknown;
    const { router } = renderRoute('/w/acme/profile', {
      session: signedIn,
      handlers: [
        ...workspaceLookups,
        profileHandler(),
        http.delete('/api/v1/me', async ({ request }) => {
          body = await request.json();
          return new HttpResponse(null, { status: 204 });
        }),
      ],
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Delete my account' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete your account?' });
    await userEvent.type(within(dialog).getByLabelText('Password'), 'my-password-1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete my account' }));
    expect(await screen.findByText('Your account has been deleted.')).toBeVisible();
    expect(router.state.location.pathname).toBe('/w/acme/login');
    expect(body).toEqual({ password: 'my-password-1' });
  });

  it('for the owner, deleting shows the OWNER_MUST_TRANSFER message', async () => {
    renderRoute('/w/acme/profile', {
      session: { user: owner, organization: acme },
      handlers: [
        ...workspaceLookups,
        profileHandler({ id: owner.id }),
        http.delete('/api/v1/me', () => problem(409, 'OWNER_MUST_TRANSFER')),
      ],
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Delete my account' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete your account?' });
    await userEvent.type(within(dialog).getByLabelText('Password'), 'my-password-1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete my account' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Transfer ownership to another admin before deleting your account.',
    );
  });
});
