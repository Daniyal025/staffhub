import { expect, test, type Page } from '@playwright/test';
import { openDemo, switchTo } from './demo';

const iso = (date: Date) => date.toISOString().slice(0, 10);

/** Monday `weeks` weeks after the coming one, and the Wednesday after it (UTC dates). */
function mondayToWednesday(weeks: number): { start: string; end: string } {
  const day = new Date();
  day.setUTCHours(12, 0, 0, 0);
  day.setUTCDate(day.getUTCDate() + ((8 - day.getUTCDay()) % 7 || 7) + weeks * 7);
  const end = new Date(day);
  end.setUTCDate(end.getUTCDate() + 2);
  return { start: iso(day), end: iso(end) };
}

/** Days of Annual leave left, as the request form says it. */
async function annualLeft(page: Page, slug: string): Promise<number> {
  await page.goto(`/w/${slug}/leave/new`);
  await page.getByLabel('Leave type').selectOption({ label: 'Annual' });
  const line = page.getByText(/^You have [\d.]+ days? of Annual left\.$/);
  await expect(line).toBeVisible();
  const match = /You have ([\d.]+) day/.exec((await line.textContent()) ?? '');
  return Number(match?.[1]);
}

test('employee requests leave, admin approves, employee sees it approved with a lower balance and a notification', async ({
  page,
}) => {
  const { slug } = await openDemo(page);
  await switchTo(page, 'employee');
  const before = await annualLeft(page, slug);
  const reason = `End-to-end check ${String(Date.now())}`;

  // The first Monday-to-Wednesday with three working days that the employee is free for.
  let requested = false;
  for (let weeks = 0; weeks < 10 && !requested; weeks += 1) {
    const { start, end } = mondayToWednesday(weeks);
    await page.getByLabel('First day').fill(start);
    await page.getByLabel('Last day').fill(end);
    const days = page.getByRole('status').getByText(/working day/);
    await expect(days).toBeVisible();
    if ((await days.textContent()) !== '3 working days') continue;
    await page.getByLabel('Reason (optional)').fill(reason);
    await page.getByRole('button', { name: 'Request leave' }).click();
    const outcome = await Promise.race([
      page.waitForURL(/\/leave\/requests\/[^/]+$/).then(() => 'sent' as const),
      page
        .getByRole('alert')
        .waitFor()
        .then(() => 'refused' as const),
    ]);
    requested = outcome === 'sent';
  }
  expect(requested).toBe(true);
  const requestPath = new URL(page.url()).pathname;
  await expect(page.getByText('Pending', { exact: true }).first()).toBeVisible();

  await switchTo(page, 'admin');
  await page.goto(`/w/${slug}/leave/approvals`);
  const card = page.getByRole('article').filter({ hasText: reason });
  await card.getByRole('button', { name: 'Approve' }).click();
  await expect(card).toHaveCount(0);

  await switchTo(page, 'employee');
  const bell = page.getByRole('button', { name: /unread notifications?$/ });
  await expect(bell).toBeVisible();
  await bell.click();
  await expect(
    page
      .getByRole('dialog', { name: 'Notifications' })
      .getByText('Your Annual leave was approved')
      .first(),
  ).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto(requestPath);
  await expect(page.getByText('Approved', { exact: true }).first()).toBeVisible();
  expect(await annualLeft(page, slug)).toBe(before - 3);
});
