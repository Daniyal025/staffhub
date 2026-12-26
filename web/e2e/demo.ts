import { expect, type Page } from '@playwright/test';

/** Waits until the bot check on the page has passed. A development server shows none. */
export async function passBotCheck(page: Page): Promise<void> {
  await expect(page.locator('[name="cf-turnstile-response"]')).not.toHaveValue('');
}

/** Opens a fresh demo workspace from /try and waits for its home page, as the admin. */
export async function openDemo(page: Page, { botCheck = false } = {}): Promise<{ slug: string }> {
  await page.goto('/try');
  if (botCheck) await passBotCheck(page);
  await page.getByRole('button', { name: 'Open a demo workspace' }).click();
  await page.waitForURL(/\/w\/demo-[^/]+\/home$/, { timeout: 60_000 });
  const slug = /\/w\/([^/]+)\/home$/.exec(new URL(page.url()).pathname)?.[1];
  if (!slug) throw new Error(`No workspace in ${page.url()}`);
  await expect(page.getByRole('button', { name: 'Switch to employee view' })).toBeVisible();
  return { slug };
}

/** Switches the demo between the admin and the employee, landing on home. */
export async function switchTo(page: Page, view: 'admin' | 'employee'): Promise<void> {
  await page.getByRole('button', { name: `Switch to ${view} view` }).click();
  const other = view === 'admin' ? 'employee' : 'admin';
  await expect(page.getByRole('button', { name: `Switch to ${other} view` })).toBeVisible();
  await page.waitForURL(/\/home$/);
}
