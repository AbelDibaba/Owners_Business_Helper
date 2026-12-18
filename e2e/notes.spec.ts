import { expect, test, type Page } from '@playwright/test';

// Roadmap Week 3 (Day 15): notes and decisions on any record. The owner records a decision with a
// contact in the decision log, and writes a note on a task, which shows in its history (PRD NOT-1).
const n = 10_000 + Math.floor(Math.random() * 80_000);

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Phone number').fill('0911000001');
  await page.getByLabel('Password').fill('owner-dev-pass');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('link', { name: 'More' })).toBeVisible();
}

test('the owner records a decision with a contact; it shows in the log and on the contact', async ({ page }) => {
  const agreed = `E2E Tesfaye carries to Tabor for ${n} a trip`;
  await signIn(page);
  await page.goto('/more');
  await page.getByRole('link', { name: 'Decisions' }).click();
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'Soft Drinks Distribution' });

  const form = page.getByRole('form', { name: 'Record a decision' });
  await form.getByRole('textbox', { name: 'What was agreed?' }).fill(agreed);
  await form.getByLabel('With whom (optional)').selectOption({ label: 'Tesfaye Truck' });
  await form.getByRole('button', { name: 'Save decision' }).click();

  const item = page.getByRole('list', { name: 'Decision list' }).getByRole('listitem').filter({ hasText: agreed });
  await expect(item).toContainText('with Tesfaye Truck');

  // The same decision on Tesfaye's contact page; then it is removed with the app's own confirm box.
  await page.goto('/contacts');
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'Soft Drinks Distribution' });
  await page.getByRole('link').filter({ hasText: 'Tesfaye Truck' }).first().click();
  const onContact = page.getByRole('region', { name: 'Notes' }).getByRole('listitem').filter({ hasText: agreed });
  await expect(onContact).toBeVisible();
  await onContact.getByRole('button', { name: 'Remove' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
  await expect(onContact).toHaveCount(0);
});

test('a note on a task shows under Notes and in its history', async ({ page }) => {
  const title = `E2E check the fridge ${n}`;
  await signIn(page);
  await page.goto('/tasks/new');
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'Soft Drinks Distribution' });
  await page.getByLabel('What needs doing?').fill(title);
  await page.getByRole('button', { name: 'Create task' }).click();
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();

  const notes = page.getByRole('region', { name: 'Notes' });
  await notes.getByRole('textbox', { name: 'Write a note' }).fill('E2E the fridge needs a new fan');
  await notes.getByRole('button', { name: 'Add note' }).click();
  await expect(notes.getByRole('listitem').filter({ hasText: 'E2E the fridge needs a new fan' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'History' })).toContainText('added a note');
});
