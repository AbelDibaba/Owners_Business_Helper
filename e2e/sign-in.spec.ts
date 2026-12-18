import { expect, test, type Page } from '@playwright/test';

// Week 1 "done when": a user can log in and see their businesses (Roadmap Week 1).
const OWNER = { phone: '0911 000 001', password: 'owner-dev-pass' };
const MANAGER = { phone: '0911000002', password: 'manager-temp-pass' };

async function signIn(page: Page, phone: string, password: string) {
  await page.goto('/');
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.getByLabel('Phone number').fill(phone);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

const businessCards = (page: Page) => page.getByRole('list', { name: 'Your businesses' }).locator(':scope > li');

test('the owner signs in, sees his businesses, switches business and language, and signs out', async ({ page }) => {
  await signIn(page, OWNER.phone, OWNER.password);

  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
  await expect(businessCards(page)).toHaveCount(3);
  await expect(businessCards(page).first()).toContainText('Role: Owner');

  await page.getByRole('combobox', { name: 'Business' }).selectOption({ label: 'Sanpolo EV' });
  await expect(businessCards(page)).toHaveCount(1);
  await expect(businessCards(page)).toContainText('Sanpolo EV');

  // Language and sign out live under More (design/ui-redesign.md §1).
  await page.getByRole('link', { name: 'More' }).click();
  await page.getByRole('button', { name: 'አማርኛ' }).click();
  await page.getByRole('link', { name: 'ዛሬ' }).click();
  await expect(page.getByRole('heading', { name: 'ዛሬ', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'ተጨማሪ' }).click();
  await page.getByRole('button', { name: 'English' }).click();

  // Dark mode is a switch saved on this device.
  await page.getByRole('switch', { name: 'Dark mode' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.getByRole('switch', { name: 'Dark mode' }).click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto('/');
  await expect(page).toHaveURL(/\/sign-in$/); // the session is really gone
});

test('a wrong password is refused with a clear message', async ({ page }) => {
  await signIn(page, OWNER.phone, 'not-the-password');
  await expect(page.getByRole('alert')).toHaveText('Wrong phone number or password.');
  await expect(page).toHaveURL(/\/sign-in$/);
});

test('a manager with a temporary password must choose a new one, then sees only his business', async ({ page }) => {
  await signIn(page, MANAGER.phone, MANAGER.password);
  await expect(page).toHaveURL(/\/change-password$/);

  await page.getByLabel('Temporary password').fill(MANAGER.password);
  await page.getByLabel('New password', { exact: true }).fill('manager-own-pass');
  await page.getByLabel('New password again').fill('manager-own-pass');
  await page.getByRole('button', { name: 'Save password' }).click();

  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
  await expect(businessCards(page)).toHaveCount(1);
  await expect(businessCards(page)).toContainText('Sanpolo EV');
  await expect(businessCards(page)).toContainText('Cannot see money');
  // Staff land on what is due: no "Waiting for me" (they do not decide).
  await expect(page.getByRole('heading', { name: 'Due and overdue' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Waiting for me/ })).toHaveCount(0);
});
