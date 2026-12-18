import { expect, test, type Page } from '@playwright/test';

// Roadmap Week 3 (Day 12): the owner records money with a receipt photo (the week's "Done when"),
// sees the photo on the entry, and adds a license whose expiry shows in "Expiring soon" (DOC-1).
// The files go to the local SeaweedFS store through signed links, as they will to R2.
const n = 10_000 + Math.floor(Math.random() * 80_000);
// A 1×1 PNG.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Phone number').fill('0911000001');
  await page.getByLabel('Password').fill('owner-dev-pass');
  await page.getByRole('button', { name: 'Sign in' }).click();
  // Signed in once the app frame shows (the button reads "Signing in…" for a moment first).
  await expect(page.getByRole('link', { name: 'More' })).toBeVisible();
}

test('the owner records money with a receipt photo and sees it on the entry', async ({ page }) => {
  const note = `E2E receipt sale ${n}`;
  await signIn(page);
  await page.goto('/money/new');
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'Soft Drinks Distribution' });
  await page.getByLabel('Amount').fill(String(n));
  await page.getByText('Cash', { exact: true }).click();
  await page.getByLabel('Note (optional)').fill(note);
  await page.getByLabel('Add receipt photo').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByRole('img', { name: 'receipt.png' })).toBeVisible();
  await page.getByRole('button', { name: 'Save entry' }).click();

  await expect(page).toHaveURL(/\/money\?day=/);
  const list = page.getByRole('list', { name: 'Money entries' });
  await list.getByRole('listitem').filter({ hasText: note }).getByRole('link').click();
  const receipts = page.getByRole('region', { name: 'Receipt photos' });
  await expect(receipts.getByRole('heading')).toHaveText('Receipt photos · 1');
  // The photo is shown from storage through a signed link.
  const photo = receipts.getByRole('img');
  await expect(photo).toHaveJSProperty('complete', true);
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);

  await page.getByRole('button', { name: 'Archive entry' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Archive entry' }).click();
  await expect(page).toHaveURL(/\/money\?day=/);
});

test('the owner adds a license with an expiry date; it shows in "Expiring soon"', async ({ page }) => {
  const title = `E2E import permit ${n}`;
  const inTenDays = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Addis_Ababa' }).format(Date.now() + 10 * 86_400_000);
  await signIn(page);
  await page.goto('/more');
  await page.getByRole('link', { name: 'Documents' }).click();
  await expect(page.getByRole('heading', { name: 'Documents', level: 1 })).toBeVisible();
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'Soft Drinks Distribution' });

  const form = page.getByRole('form', { name: 'Add a license, contract or other file' });
  await form.getByLabel('Add photo or PDF').setInputFiles({ name: 'permit.pdf', mimeType: 'application/pdf', buffer: pdf });
  await form.getByLabel('Title').fill(title);
  await form.getByLabel('Kind').selectOption({ label: 'License' });
  await form.getByLabel('Expiry date (optional)').fill(inTenDays);
  await form.getByRole('button', { name: 'Save file' }).click();

  const files = page.getByRole('list', { name: 'Business files' });
  await expect(files.getByRole('listitem').filter({ hasText: title })).toContainText('10 days left');
  await expect(page.getByRole('list', { name: 'Expiring soon' }).getByRole('listitem').filter({ hasText: title }))
    .toContainText('Soft Drinks Distribution');

  // Remove it again so the sample data stays tidy.
  const row = files.getByRole('listitem').filter({ hasText: title });
  await row.getByRole('button', { name: 'Edit' }).click();
  await row.getByRole('button', { name: 'Remove' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
  await expect(files.getByRole('listitem').filter({ hasText: title })).toHaveCount(0);
});
