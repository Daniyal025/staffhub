import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { acme, employee } from '@/test/fixtures';
import { ticket } from '@/test/helpdesk';
import { renderRoute } from '@/test/render';

const signedIn = { user: employee, organization: acme };
const categories = http.get('/api/v1/helpdesk/categories', () =>
  HttpResponse.json({
    items: [
      { id: 'cat-it', name: 'IT' },
      { id: 'cat-fac', name: 'Facilities' },
    ],
  }),
);

describe('raise a ticket', () => {
  it('posts { categoryId, priority, subject, description } with priority defaulting to Medium, and opens it', async () => {
    let body: unknown;
    const { router } = renderRoute('/w/acme/helpdesk/new', {
      session: signedIn,
      handlers: [
        categories,
        http.post('/api/v1/helpdesk/tickets', async ({ request }) => {
          body = await request.json();
          return HttpResponse.json(ticket('t-new'), { status: 201 });
        }),
      ],
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Raise a ticket' })).toBeVisible();
    await screen.findByRole('option', { name: 'Facilities' });
    expect(screen.getByRole('combobox', { name: 'Priority' })).toHaveValue('medium');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Category' }), 'Facilities');
    await userEvent.type(screen.getByLabelText('Subject'), 'Broken chair');
    await userEvent.type(screen.getByLabelText('What happened?'), 'The chair at desk 4 wobbles.');
    await userEvent.click(screen.getByRole('button', { name: 'Raise ticket' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/w/acme/helpdesk/tickets/t-new');
    });
    expect(body).toEqual({
      categoryId: 'cat-fac',
      priority: 'medium',
      subject: 'Broken chair',
      description: 'The chair at desk 4 wobbles.',
    });
  });

  it('says what is missing before sending', async () => {
    let posted = false;
    renderRoute('/w/acme/helpdesk/new', {
      session: signedIn,
      handlers: [
        categories,
        http.post('/api/v1/helpdesk/tickets', () => {
          posted = true;
          return HttpResponse.json(ticket('t-new'), { status: 201 });
        }),
      ],
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Raise ticket' }));
    expect(await screen.findByText('Choose a category.')).toBeVisible();
    expect(screen.getByText('Add a subject.')).toBeVisible();
    expect(screen.getByText('Describe what happened.')).toBeVisible();
    expect(posted).toBe(false);
  });
});
