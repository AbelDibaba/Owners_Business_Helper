import { expect, test, type Page } from '@playwright/test';

// Roadmap Week 3 (Day 14): the owner jots down a quick log with an amount and a photo, then turns it
// into a money entry (the photo moves with it), and turns a General one into a task (PRD principle 9).
const n = 10_000 + Math.floor(Math.random() * 80_000);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Phone number').fill('0911000001');
  await page.getByLabel('Password').fill('owner-dev-pass');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('link', { name: 'More' })).toBeVisible();
}

test('a quick log with a photo becomes a money entry; the photo moves with it', async ({ page }) => {
  const text = `E2E diesel at Hawassa ${n}`;
  await signIn(page);
  await page.goto('/quick-log/new');
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'Soft Drinks Distribution' });
  await page.getByLabel('What happened?').fill(text);
  await page.getByLabel('Amount (optional)').fill(String(n));
  await page.getByLabel('Add a photo').setInputFiles({ name: 'diesel.png', mimeType: 'image/png', buffer: png });
  await page.getByRole('button', { name: 'Save quick log' }).click();

  await expect(page).toHaveURL(/\/quick-log$/);
  const list = page.getByRole('list', { name: 'Quick logs' });
  await list.getByRole('link').filter({ hasText: text }).click();
  await expect(page.getByText(text)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Photos' }).getByRole('heading')).toHaveText('Photos · 1');

  // Turn into a money entry: the form opens filled from the quick log.
  await page.getByRole('link', { name: 'Money entry' }).click();
  await expect(page.getByRole('heading', { name: 'Make it a money entry' })).toBeVisible();
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue(String(n));
  await expect(page.getByLabel('Note (optional)')).toHaveValue(text);
  await page.getByRole('button', { name: 'Save and link' }).click();

  await expect(page).toHaveURL(/\/money\/[0-9a-f-]+$/);
  await expect(page.getByRole('region', { name: 'Receipt photos' }).getByRole('heading')).toHaveText('Receipt photos · 1');

  // No longer waiting; "All" shows what it became.
  await page.goto('/quick-log');
  await expect(page.getByRole('list', { name: 'Quick logs' }).getByText(text)).toHaveCount(0);
  await page.getByRole('group', { name: 'Quick log' }).getByRole('button', { name: 'All' }).click();
  await expect(page.getByRole('list', { name: 'Quick logs' }).getByRole('link').filter({ hasText: text }))
    .toContainText('Turned into: Money entry');
});

test('a General quick log becomes a General task', async ({ page }) => {
  const text = `E2E ask the bank about the loan ${n}`;
  await signIn(page);
  await page.goto('/quick-log/new');
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'General' });
  await expect(page.getByText('Photos can be added to a business\'s quick logs only.')).toBeVisible();
  await page.getByLabel('What happened?').fill(text);
  await page.getByRole('button', { name: 'Save quick log' }).click();

  await page.getByRole('list', { name: 'Quick logs' }).getByRole('link').filter({ hasText: text }).click();
  await page.getByRole('link', { name: 'Task', exact: true }).click();
  await expect(page.getByLabel('What needs doing?')).toHaveValue(text);
  await page.getByRole('button', { name: 'Save and link' }).click();
  await expect(page).toHaveURL(/\/businesses\/general\/tasks\/[0-9a-f-]+$/);
  await expect(page.getByRole('heading', { name: text, level: 1 })).toBeVisible();
});
