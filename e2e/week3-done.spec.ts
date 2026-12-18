import { expect, test, type Page } from '@playwright/test';

// Roadmap Week 3 "Done when": the owner can record a day's money for each business and attach a
// receipt photo in under 30 seconds. This checks each business's full flow (form, photo, save,
// back on the day's list) stays well inside that budget; a person's own timing is checked by hand.
const n = 10_000 + Math.floor(Math.random() * 80_000);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Phone number').fill('0911000001');
  await page.getByLabel('Password').fill('owner-dev-pass');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('link', { name: 'More' })).toBeVisible();
}

for (const business of ['Sanpolo EV', 'Soft Drinks Distribution', 'Hawassa SACCO']) {
  test(`a day's money with a receipt photo for ${business} in under 30 seconds`, async ({ page }) => {
    await signIn(page);
    const started = Date.now();
    await page.goto('/money/new');
    await page.getByRole('main').getByLabel('Business').selectOption({ label: business });
    await page.getByLabel('Amount').fill(String(n));
    const note = `E2E day's sales ${business} ${n}`;
    await page.getByLabel('Note (optional)').fill(note);
    await page.getByLabel('Add receipt photo').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: png });
    await page.getByRole('button', { name: 'Save entry' }).click();
    await expect(page).toHaveURL(/\/money\?day=/);
    await expect(page.getByRole('list', { name: 'Money entries' }).getByRole('listitem').filter({ hasText: note })).toBeVisible();
    expect(Date.now() - started).toBeLessThan(30_000);
  });
}
