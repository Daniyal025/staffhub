import { expect, test } from '@playwright/test';
import { openDemo, switchTo } from './demo';

test('employee raises a ticket, admin replies and resolves it, employee sees the reply and rates it', async ({
  page,
}) => {
  const { slug } = await openDemo(page);
  await switchTo(page, 'employee');
  const subject = `Printer on floor 3 jams ${String(Date.now())}`;
  const reply = 'A new fuser is fitted. Try it now.';

  await page.goto(`/w/${slug}/helpdesk/new`);
  const category = page.getByLabel('Category');
  await expect(category.locator('option')).not.toHaveCount(1);
  await category.selectOption({ index: 1 });
  await page.getByLabel('Priority').selectOption('high');
  await page.getByLabel('Subject').fill(subject);
  await page.getByLabel('What happened?').fill('Every print jams after two pages.');
  await page.getByRole('button', { name: 'Raise ticket' }).click();
  await page.waitForURL(/\/helpdesk\/tickets\/[^/]+$/);
  const ticketPath = new URL(page.url()).pathname;
  await expect(page.getByRole('heading', { level: 1, name: subject })).toBeVisible();

  await switchTo(page, 'admin');
  await page.goto(ticketPath);
  await page.getByLabel('Reply').fill(reply);
  await page.getByRole('button', { name: 'Send reply' }).click();
  await expect(page.getByRole('list', { name: 'Conversation' }).getByText(reply)).toBeVisible();
  const panel = page.getByRole('region', { name: 'Manage this ticket' });
  await panel.getByLabel('Status').selectOption({ label: 'Resolved' });
  await expect(panel.getByLabel('Status')).toHaveValue('resolved');

  await switchTo(page, 'employee');
  await page.goto(ticketPath);
  await expect(page.getByRole('list', { name: 'Conversation' }).getByText(reply)).toBeVisible();
  await expect(page.getByText('Resolved', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: '5 out of 5' }).click();
  await expect(page.getByText('You rated this 5 out of 5.')).toBeVisible();
});
