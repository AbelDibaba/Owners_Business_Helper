import { expect, test } from '@playwright/test';

// Roadmap Week 2 (Day 6): the owner creates a business from a template on his phone, ticks the
// setup checklist, switches a module, adds a location and archives the business again.
test('the owner sets up a new business from a template', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Phone number').fill('0911000001');
  await page.getByLabel('Password').fill('owner-dev-pass');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await page.getByRole('link', { name: 'Businesses' }).click();
  await expect(page.getByRole('list', { name: 'Businesses' }).getByRole('listitem')).toHaveCount(3);
  await page.getByRole('link', { name: 'Add business' }).click();

  const name = `E2E Shop ${Date.now()}`;
  await page.getByRole('radio', { name: /Distribution/ }).check();
  await expect(page.getByText('Adds 8 setup steps.', { exact: false })).toBeVisible();
  await page.getByLabel('Business name').fill(name);
  await page.getByLabel('Location name').fill('Piassa store');
  await page.getByLabel('Type').selectOption('store');
  await page.getByRole('button', { name: 'Create business' }).click();

  // Lands on the new business: registering, with the template's checklist and modules.
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.getByText('Being registered').first()).toBeVisible();
  const checklist = page.getByRole('list', { name: 'Setup checklist' });
  await expect(checklist.getByRole('checkbox')).toHaveCount(8);
  await checklist.getByRole('checkbox', { name: 'Registration' }).click();
  await expect(checklist.getByRole('checkbox', { name: 'Registration' })).toBeChecked();
  await expect(page.getByText('1 of 8 done')).toBeVisible();

  await expect(page.getByRole('checkbox', { name: 'Pipelines' })).not.toBeChecked();
  await page.getByRole('checkbox', { name: 'Pipelines' }).click();
  await expect(page.getByRole('checkbox', { name: 'Pipelines' })).toBeChecked();

  await expect(page.getByRole('list', { name: 'Locations' })).toContainText('Piassa store');
  await page.getByLabel('Status').selectOption('active');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Saved.');

  // Archive it again so the sample data keeps its three businesses.
  await page.getByRole('button', { name: 'Archive business' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Archive business' }).click();
  await expect(page).toHaveURL(/\/businesses$/);
  await expect(page.getByRole('list', { name: 'Businesses' })).not.toContainText(name);
});
