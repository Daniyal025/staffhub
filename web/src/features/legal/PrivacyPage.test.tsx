import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { screen, within } from '@testing-library/react';
import { renderRoute } from '@/test/render';

vi.mock('@/lib/product', () => ({ productName: 'Rosterly', contactEmail: 'hi@example.com' }));

const api = (path: string) => readFileSync(resolve(process.cwd(), '../api/src', path), 'utf8');

/** A period as the code that applies it states it. */
function period(source: string, pattern: RegExp): string {
  const value = pattern.exec(source)?.[1];
  if (!value) throw new Error(`Nothing matches ${String(pattern)}`);
  return value;
}

async function pageText(): Promise<string> {
  renderRoute('/privacy');
  await screen.findByRole('heading', { level: 1, name: /handles your data/ });
  return screen.getByRole('main').textContent;
}

describe('the privacy page', () => {
  it('/privacy is public and shows the product name and the contact address', async () => {
    renderRoute('/privacy');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'How Rosterly handles your data' }),
    ).toBeVisible();
    for (const link of screen.getAllByRole('link', { name: 'hi@example.com' })) {
      expect(link).toHaveAttribute('href', 'mailto:hi@example.com');
    }
    expect(screen.getByRole('main')).not.toHaveTextContent('StaffHub');
  });

  it('states the same periods the code uses', async () => {
    const policy = api('lib/lifecycle-policy.ts');
    const days = (name: string) => period(policy, new RegExp(`${name} = (\\d+);`));
    const demoHours = period(api('config/env.ts'), /SANDBOX_TTL_HOURS:.*default\((\d+)\)/);
    const text = await pageText();
    expect(text).toContain(`not confirmed within ${days('UNVERIFIED_TTL_DAYS')} days`);
    expect(text).toContain(`deleted after ${demoHours} hours`);
    expect(text).toContain(`no one signs in for ${days('INACTIVITY_WARN_DAYS')} days`);
    expect(text).toContain(`${days('INACTIVITY_DELETE_AFTER_WARN_DAYS')} days after that email`);
    expect(text).toContain(`${days('DELETION_GRACE_DAYS')} days to change their mind`);
    expect(text).toContain(`${days('OUTBOX_RETENTION_DAYS')} days after they were written`);
  });

  it('names every company that handles the data', async () => {
    const text = await pageText();
    for (const name of ['Amazon Web Services', 'Neon', 'Cloudflare', 'Resend', 'Google']) {
      expect(text).toContain(name);
    }
  });

  it('says what the phone demo keeps in the browser and what the server logs hold', async () => {
    const text = await pageText();
    expect(text).toMatch(/phone demo keeps its sign-in in your browser.s storage/);
    expect(text).toMatch(/Server logs also hold IP addresses and the words you search for/);
  });

  it('makes no absolute promise', async () => {
    expect(await pageText()).not.toMatch(/completely|100%|never leaves|totally secure/i);
  });

  it('says how to delete an account in the app, on the web and without either', async () => {
    renderRoute('/privacy');
    const link = await screen.findByRole('link', { name: 'the account deletion page' });
    expect(link).toHaveAttribute('href', '/delete-account');
    expect(screen.getByRole('main')).toHaveTextContent('Delete my account');
  });

  it.each([
    '/',
    '/find-workspace',
    '/signup',
    '/signup/check-email',
    '/verify-email',
    '/set-password',
    '/try',
    '/delete-account',
  ])('%s links to it from the footer', async (path) => {
    renderRoute(path);
    const footer = await screen.findByRole('contentinfo');
    expect(within(footer).getByRole('link', { name: 'Privacy' })).toHaveAttribute(
      'href',
      '/privacy',
    );
  });

  it('the sign-up form links to it before the button', async () => {
    renderRoute('/signup');
    const button = await screen.findByRole('button', { name: 'Create workspace' });
    const link = screen.getByRole('link', { name: 'how your data is handled' });
    expect(link).toHaveAttribute('href', '/privacy');
    expect(link.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('account deletion names the product and offers a way without signing in', async () => {
    renderRoute('/delete-account');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Delete your Rosterly account' }),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'hi@example.com' })).toHaveAttribute(
      'href',
      'mailto:hi@example.com',
    );
  });
});
