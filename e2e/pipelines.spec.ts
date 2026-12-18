import { expect, test, type Page } from '@playwright/test';

// Roadmap Week 4 (Day 16): pipelines and stages. Sanpolo EV starts with the two ready-made
// pipelines; the owner makes a new pipeline, reorders and removes a stage, then archives it
// (PRD principle 3 "configurable, not hard-coded", PIP-1).
const n = 10_000 + Math.floor(Math.random() * 80_000);

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Phone number').fill('0911000001');
  await page.getByLabel('Password').fill('owner-dev-pass');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('link', { name: 'More' })).toBeVisible();
}

async function openSanpolo(page: Page) {
  await page.goto('/businesses');
  await page.getByRole('list', { name: 'Businesses' }).getByRole('link').filter({ hasText: 'Sanpolo EV' }).first().click();
  await expect(page.getByRole('heading', { name: 'Pipelines' })).toBeVisible();
}

test('Sanpolo EV has the ready-made Import from China and Local assembler pipelines', async ({ page }) => {
  await signIn(page);
  await openSanpolo(page);
  const china = page.getByRole('list', { name: 'Stages of Import from China' }).getByRole('listitem');
  await expect(china).toHaveCount(9);
  await expect(china.first()).toHaveText('1. In production');
  await expect(page.getByRole('list', { name: 'Stages of Local assembler' }).getByRole('listitem')).toHaveCount(3);
  // Both are added already, so no "Add ready-made" button is offered.
  await expect(page.getByRole('button', { name: /^Add “/ })).toHaveCount(0);
});

test('the owner makes a pipeline, reorders and removes a stage, then archives it', async ({ page }) => {
  const name = `E2E Dealer onboarding ${n}`;
  await signIn(page);
  await openSanpolo(page);
  await page.getByRole('link', { name: 'New pipeline' }).click();

  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('One case is called').fill('Dealer');
  await page.getByLabel('Code letters').fill('dl');
  await page.getByLabel('Stage 1 name').fill('Signed');
  await page.getByRole('button', { name: 'Add stage' }).click();
  await page.getByLabel('Stage 2 name').fill('Applied');
  await page.getByRole('button', { name: 'Add stage' }).click();
  await page.getByLabel('Stage 3 name').fill('Trained');
  await page.getByRole('button', { name: 'Save pipeline' }).click();

  // Back on settings with three stages, the last one final by default.
  const stages = page.getByRole('list', { name: `Stages of ${name}` }).getByRole('listitem');
  await expect(stages).toHaveText(['1. Signed', '2. Applied', '3. Trained']);
  await expect(page.getByRole('list', { name: 'Pipelines' }).getByRole('listitem').filter({ hasText: name })).toContainText('DL-001');

  // Edit: "Applied" goes first, "Trained" is removed (kept in history, not deleted).
  await page.getByRole('list', { name: 'Pipelines' }).getByRole('listitem').filter({ hasText: name })
    .getByRole('link', { name: 'Edit stages' }).click();
  await page.getByRole('button', { name: 'Move stage 2 up' }).click();
  await page.getByRole('button', { name: 'Remove stage 3' }).click();
  await page.getByRole('button', { name: 'Save pipeline' }).click();
  await expect(stages).toHaveText(['1. Applied', '2. Signed']);

  // Archive it with the app's own confirm box.
  await page.getByRole('list', { name: 'Pipelines' }).getByRole('listitem').filter({ hasText: name })
    .getByRole('link', { name: 'Edit stages' }).click();
  await page.getByRole('button', { name: 'Archive pipeline' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Archive pipeline' }).click();
  await expect(page.getByRole('heading', { name: 'Pipelines' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Pipelines' })).not.toContainText(name);
});
