import { expect, test, type Page } from '@playwright/test';

// Roadmap Week 2 (Day 7): the owner invites a person by phone with a temporary password, and that
// person signs in, chooses their own password and sees only that business (PRD USR-1, USR-2).
const OWNER = { phone: '0911000001', password: 'owner-dev-pass' };

async function signIn(page: Page, phone: string, password: string) {
  await page.goto('/sign-in');
  await page.getByLabel('Phone number').fill(phone);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('the owner invites a SACCO officer, who signs in with the temporary password', async ({ page }) => {
  // A fresh phone each run (09172…); names starting "E2E " are cleaned up by the global setup.
  const phone = `09172${String(Math.floor(Math.random() * 1e5)).padStart(5, '0')}`;
  const name = `E2E Officer ${phone.slice(-5)}`;

  await signIn(page, OWNER.phone, OWNER.password);
  await page.getByRole('link', { name: 'Businesses' }).click();
  await page.getByRole('link', { name: /Hawassa SACCO/ }).click();

  await page.getByRole('button', { name: 'Invite someone' }).click();
  const form = page.getByRole('form', { name: 'Invite someone' });
  await form.getByLabel('Full name').fill(name);
  await form.getByLabel('Phone number').fill(phone);
  await form.getByLabel('Role').selectOption({ label: 'Staff' });
  await form.getByRole('button', { name: 'Invite', exact: true }).click();

  const password = (await page.getByLabel('Temporary password').textContent())!.trim();
  expect(password).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  await page.getByRole('button', { name: 'Done' }).click();
  const people = page.getByRole('list', { name: 'People' });
  await expect(people).toContainText(name);
  await expect(people.getByRole('listitem').filter({ hasText: name })).toContainText('Temporary password');

  await page.getByRole('link', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, phone, password);
  await expect(page).toHaveURL(/\/change-password$/);
  await page.getByLabel('Temporary password').fill(password);
  await page.getByLabel('New password', { exact: true }).fill('officer-own-pass');
  await page.getByLabel('New password again').fill('officer-own-pass');
  await page.getByRole('button', { name: 'Save password' }).click();

  const cards = page.getByRole('list', { name: 'Your businesses' }).locator(':scope > li');
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('Hawassa SACCO');
  await expect(cards).toContainText('Role: Staff');
  await page.getByRole('link', { name: 'More' }).click();
  await expect(page.getByRole('link', { name: 'Tasks', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Roles' })).toHaveCount(0); // owner only
});

test('the owner changes what a role may do', async ({ page }) => {
  await signIn(page, OWNER.phone, OWNER.password);
  await page.getByRole('link', { name: 'More' }).click();
  await page.getByRole('link', { name: 'Roles' }).click();
  const staff = page.getByRole('list', { name: 'Permissions of Staff' });
  const toggle = staff.getByRole('button', { name: 'Calendar: View' });
  const before = await toggle.getAttribute('aria-pressed');
  await toggle.click();
  await page.getByRole('button', { name: 'Save permissions' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved.');
  await page.reload();
  await expect(page.getByRole('list', { name: 'Permissions of Staff' }).getByRole('button', { name: 'Calendar: View' }))
    .toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true');
});
