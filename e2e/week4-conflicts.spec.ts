import { execSync } from 'node:child_process';
import { devices, expect, test, type Browser, type Page } from '@playwright/test';

// Roadmap Week 4 "Done when" (second half, Day 18): two people recording the same stage get the
// conflict screen. The owner and the manager have the same shipment open; the owner sees the live
// "updating now" label; the manager saves "At Modjo" first, so the owner's save shows the existing
// entry and the owner confirms it (PRD CNF-2, ACT-2). Then both edit the shipment's details and the
// second save shows both versions side by side (CNF-3). The manager's password is put back to the
// temporary one afterwards, as the sign-in test expects.
const n = 10_000 + Math.floor(Math.random() * 80_000);
const title = `E2E conflict batch ${n}`;

async function signedIn(browser: Browser, phone: string, password: string): Promise<Page> {
  const context = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByLabel('Phone number').fill(phone);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  if (password === 'manager-temp-pass') {
    await expect(page).toHaveURL(/\/change-password$/);
    await page.getByLabel('Temporary password').fill(password);
    await page.getByLabel('New password', { exact: true }).fill('manager-e2e-pass');
    await page.getByLabel('New password again').fill('manager-e2e-pass');
    await page.getByRole('button', { name: 'Save password' }).click();
  }
  await expect(page.getByRole('link', { name: 'More' })).toBeVisible();
  return page;
}

// The manager starts with the temporary password (the sign-in test changes it), and gets it back after.
test.beforeAll(() => {
  execSync('pnpm --filter @obh/api seed:dev', { stdio: 'ignore' });
});
test.afterAll(() => {
  execSync('pnpm --filter @obh/api seed:dev', { stdio: 'ignore' });
});

test('two people recording the same stage get the conflict screen; edits are compared side by side', async ({ browser }) => {
  const owner = await signedIn(browser, '0911000001', 'owner-dev-pass');
  await owner.goto('/shipments');
  await expect(owner.getByRole('combobox', { name: 'Pipeline' })).toBeVisible();
  await owner.getByRole('link', { name: 'New shipment' }).click();
  await expect(owner.getByRole('heading', { name: 'New shipment', level: 1 })).toBeVisible();
  await owner.getByLabel('Pipeline').selectOption({ label: 'Import from China' });
  await owner.getByLabel('Name (optional)').fill(title);
  await owner.getByRole('button', { name: 'Create shipment' }).click();
  await expect(owner.getByRole('heading', { level: 1 })).toContainText(title);
  const url = owner.url();

  const manager = await signedIn(browser, '0911000002', 'manager-temp-pass');
  await manager.goto(url);
  await expect(manager.getByRole('heading', { level: 1 })).toContainText(title);

  // Both pick "At Modjo". While the manager fills the form, the owner sees the live label.
  const ownerForm = owner.getByRole('form', { name: 'Record stage' });
  const managerForm = manager.getByRole('form', { name: 'Record stage' });
  await ownerForm.getByLabel('Stage reached').selectOption({ label: 'At Modjo' });
  await managerForm.getByLabel('Stage reached').selectOption({ label: 'At Modjo' });
  await managerForm.getByLabel('Note (optional)').fill('Container at Modjo, agent called');
  await expect(owner.getByRole('status', { name: 'Live' })).toHaveText('Manager (dev) is updating this shipment now');

  // The manager saves first; the owner's page reloads by itself and the label goes away.
  await managerForm.getByRole('button', { name: 'Save stage' }).click();
  await expect(managerForm.getByRole('status')).toContainText('Saved: At Modjo.');
  const ownerStages = owner.getByRole('list', { name: 'Stages' }).getByRole('listitem');
  await expect(ownerStages.filter({ hasText: 'At Modjo' })).toContainText('Manager (dev)');
  await expect(owner.getByRole('status', { name: 'Live' })).toHaveCount(0);

  // The owner saves too: the conflict screen shows the manager's entry; the owner confirms it.
  await ownerForm.getByRole('button', { name: 'Save stage' }).click();
  const clash = owner.getByRole('alertdialog', { name: '“At Modjo” is already recorded' });
  await expect(clash).toContainText('Container at Modjo, agent called');
  await expect(clash.getByRole('button', { name: 'Correct it with mine' })).toBeVisible();   // the owner may correct anyone's
  await clash.getByRole('button', { name: 'Confirm it' }).click();
  await expect(ownerStages.filter({ hasText: 'At Modjo' })).toContainText('confirmed by Owner (dev)');
  // Only one entry for the stage: no duplicate was made.
  await expect(owner.getByText(/earlier entr/)).toHaveCount(0);

  // CNF-3: both edit the details; the second save shows both versions side by side.
  await owner.getByRole('button', { name: 'Edit details' }).click();
  await manager.getByRole('button', { name: 'Edit details' }).click();
  await manager.getByLabel('Name (optional)').fill(`${title} (manager)`);
  await manager.getByRole('form', { name: 'Edit details' }).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(manager.getByRole('heading', { level: 1 })).toContainText(`${title} (manager)`);
  await owner.getByLabel('Name (optional)').first().fill(`${title} (owner)`);
  await owner.getByRole('form', { name: 'Edit details' }).getByRole('button', { name: 'Save', exact: true }).click();
  const compare = owner.getByRole('alertdialog', { name: 'Changed by someone else after you opened it' });
  await expect(compare).toContainText(`${title} (manager)`);
  await expect(compare).toContainText(`${title} (owner)`);
  await compare.getByRole('button', { name: 'Use mine' }).click();
  await expect(owner.getByRole('heading', { level: 1 })).toContainText(`${title} (owner)`);

  // Cancel the test shipment with the app's own confirm box.
  await owner.getByRole('button', { name: 'Cancel shipment' }).click();
  await owner.getByRole('alertdialog').getByRole('button', { name: 'Cancel shipment' }).click();
  await expect(owner.getByRole('button', { name: 'Bring back' })).toBeVisible();
});
