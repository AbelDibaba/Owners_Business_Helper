import { expect, test, type Page } from '@playwright/test';

// Roadmap Week 3 (Day 11): the owner records a day's money from the Add button, sees the day's
// totals, is warned about a likely duplicate (CNF-6) and saves anyway, then archives both entries.
const amount = 10_000 + Math.floor(Math.random() * 80_000);
const shown = amount.toLocaleString('en-US');
const note = `E2E shop sales ${amount}`;

async function record(page: Page) {
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'Soft Drinks Distribution' });
  await page.getByLabel('Amount').fill(shown);
  await page.getByText('telebirr', { exact: true }).click();
  await page.getByLabel('Category').selectOption({ label: 'Shop sales' });
  await page.getByLabel('Note (optional)').fill(note);
  await page.getByRole('button', { name: 'Save entry' }).click();
}

test('the owner records money, is warned about a duplicate, and sees the day\'s totals', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Phone number').fill('0911000001');
  await page.getByLabel('Password').fill('owner-dev-pass');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await page.getByRole('button', { name: 'Add' }).click();
  await page.getByRole('navigation', { name: 'Add' }).getByRole('link', { name: 'Money' }).click();
  await expect(page.getByRole('heading', { name: 'Record money' })).toBeVisible();
  await record(page);

  await expect(page).toHaveURL(/\/money\?day=/);
  const list = page.getByRole('list', { name: 'Money entries' });
  await expect(list.getByRole('listitem').filter({ hasText: note })).toHaveCount(1);
  await expect(list.getByRole('listitem').filter({ hasText: note })).toContainText(`+${shown} ETB`);
  await expect(page.getByRole('list', { name: 'By channel' })).toContainText('telebirr');

  // The same amount again on the same day: the app's own confirm box warns, "Save anyway" saves.
  await page.getByRole('link', { name: 'Record money' }).click();
  await record(page);
  const ask = page.getByRole('alertdialog', { name: 'This looks like a duplicate' });
  await expect(ask).toContainText(`${shown} ETB`);
  await ask.getByRole('button', { name: 'Save anyway' }).click();
  await expect(list.getByRole('listitem').filter({ hasText: note })).toHaveCount(2);

  // Archive both so the sample data stays tidy.
  for (let left = 2; left > 0; left--) {
    await list.getByRole('listitem').filter({ hasText: note }).first().getByRole('link').click();
    await page.getByRole('button', { name: 'Archive entry' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Archive entry' }).click();
    await expect(list.getByRole('listitem').filter({ hasText: note })).toHaveCount(left - 1);
  }
});
