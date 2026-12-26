import { expect, test, type Page } from '@playwright/test';
import { openDemo, passBotCheck } from '../e2e/demo';

const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:8025';

/** A 1x1 PNG. */
const LOGO = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
);

const problems: string[] = [];

/** Whether a console error is one the browser logs for an answer the app expects. */
function isExpected(url: string, text: string): boolean {
  // A visitor with no session: the app asks once, and is told so.
  return url.endsWith('/api/v1/auth/refresh') && text.includes('401');
}

test.beforeEach(async ({ context, baseURL }) => {
  problems.length = 0;
  const origin = new URL(baseURL ?? '').origin;
  // Runs in every frame, the phone app and the bot check included.
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      console.error(`Policy violation: ${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  context.on('console', (message) => {
    const { url } = message.location();
    if (message.type() !== 'error' || isExpected(url, message.text())) return;
    // Cloudflare's own frame logs what it likes. Anything it breaks on our pages is still seen.
    if (url && !url.startsWith(origin)) return;
    problems.push(`${url}: ${message.text()}`);
  });
  context.on('weberror', (error) => {
    problems.push(String(error.error()));
  });
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

/** The first link to path in the mail sent to address, once it has arrived. */
async function linkFromMail(page: Page, address: string, path: string): Promise<string> {
  let link: string | undefined;
  await expect(async () => {
    const query = encodeURIComponent(`to:"${address}"`);
    const found = await page.request.get(`${MAILPIT}/api/v1/search?query=${query}`);
    const { messages } = (await found.json()) as { messages: { ID: string }[] };
    expect(messages).toHaveLength(1);
    const message = await page.request.get(`${MAILPIT}/api/v1/message/${messages[0]?.ID ?? ''}`);
    const { Text } = (await message.json()) as { Text: string };
    link = Text.match(/https?:\/\/\S+/g)?.find((url) => new URL(url).pathname === path);
    expect(link).toBeDefined();
  }).toPass({ timeout: 30_000 });
  return link ?? '';
}

test('sign-up mail arrives, its link opens the workspace, and an uploaded logo is shown', async ({
  page,
}) => {
  const id = Date.now().toString(36);
  const email = `admin-${id}@example.com`;
  const password = `Correct-horse-${id}`;
  await page.goto('/signup');
  await page.getByLabel('Organisation name').fill('Stack Clinic');
  await page.getByLabel('Workspace name').fill(`stack-${id}`);
  await page.getByRole('radio').first().check();
  await page.getByLabel('Your name').fill('Sam Stack');
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await passBotCheck(page);
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await page.waitForURL('**/signup/check-email');

  const link = await linkFromMail(page, email, '/verify-email');
  expect(new URL(link).origin).toBe(new URL(page.url()).origin);
  await page.goto(link);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Confirm and continue' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Get started' })).toBeVisible();

  await page.goto(`/w/stack-${id}/admin/settings`);
  await page
    .getByLabel('Upload a logo')
    .setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: LOGO });
  const logo = page.getByAltText('Current logo');
  await expect(logo).toBeVisible();
  await expect
    .poll(() => logo.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
});

test('a demo opens, and a document downloads with its own name', async ({ page }) => {
  const { slug } = await openDemo(page, { botCheck: true });
  await page.goto(`/w/${slug}/admin/documents`);
  await page.getByRole('button', { name: 'Upload a document' }).click();
  await page
    .getByLabel('Choose a file')
    .setInputFiles({ name: 'Fire plan.pdf', mimeType: 'application/pdf', buffer: PDF });
  await page.getByRole('button', { name: 'Upload document' }).click();
  await page.goto(`/w/${slug}/documents`);
  await page.getByRole('link', { name: 'Fire plan' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download' }).first().click();
  expect((await download).suggestedFilename()).toBe('Fire plan.pdf');
});

test('the phone demo opens a demo workspace inside its frame', async ({ page }) => {
  await page.goto('/m/');
  const app = page.frameLocator('iframe');
  // The app draws on a canvas. This button, made for screen readers, adds elements to find.
  await app.locator('flt-semantics-placeholder').dispatchEvent('click');
  await app.getByRole('button', { name: 'Try a demo' }).click();
  // The banner's text is also announced to screen readers, from a second element.
  await expect(app.getByText(/This is a demo workspace/).first()).toBeVisible({
    timeout: 60_000,
  });
});

test('a dark-theme visit is dark at first paint', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript(() => {
    const seen = window as Window & { themeAtFirstContent?: string };
    new MutationObserver((_, observer) => {
      if (!document.querySelector('#root > *')) return;
      seen.themeAtFirstContent = document.documentElement.dataset.theme ?? 'none';
      observer.disconnect();
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as Window & { themeAtFirstContent?: string }).themeAtFirstContent,
    ),
  ).toBe('dark');
});

test('the refresh cookie is Secure, HttpOnly and limited to this host', async ({
  page,
  context,
}) => {
  await openDemo(page, { botCheck: true });
  const cookie = (await context.cookies()).find(({ name }) => name === 'staffhub_rt');
  // A cookie shared with subdomains would have a domain that starts with a dot.
  expect(cookie).toMatchObject({
    domain: 'localhost',
    path: '/api/v1/auth',
    secure: true,
    httpOnly: true,
    sameSite: 'Lax',
  });
});
