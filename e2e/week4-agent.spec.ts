import { expect, test, type Page } from '@playwright/test';

// Roadmap Week 4 (Day 20): the owner gives the clearing agent access to one shipment from its page;
// the agent signs in with the temporary password, sees only that shipment and records a stage
// directly; the owner's history shows who did it and how; the owner removes the access
// (PRD "Owner first", EV step 3, ACT-1, §13 outside parties).
const n = 10_000 + Math.floor(Math.random() * 80_000);
const OWNER = { phone: '0911000001', password: 'owner-dev-pass' };

async function signIn(page: Page, phone: string, password: string) {
  await page.goto('/sign-in');
  await page.getByLabel('Phone number').fill(phone);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('the clearing agent records a stage on the one shipment they were given', async ({ page, browser }) => {
  // A fresh phone each run (09173…); names starting "E2E " are cleaned up by the global setup.
  const phone = `09173${String(n).padStart(5, '0')}`;
  const agent = `E2E Agent ${n}`;
  const batch = `E2E agent batch ${n}`;

  await signIn(page, OWNER.phone, OWNER.password);
  await expect(page.getByRole('link', { name: 'More' })).toBeVisible();
  await page.goto('/contacts');
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'Sanpolo EV' });
  await page.getByRole('link', { name: 'Add contact' }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(agent);
  await page.getByRole('textbox', { name: /^Phone/ }).fill(phone);
  await page.getByRole('button', { name: 'Save contact' }).click();
  await expect(page.getByRole('heading', { name: agent, level: 1 })).toBeVisible();

  await page.goto('/shipments');
  await expect(page.getByRole('combobox', { name: 'Pipeline' })).toBeVisible();
  await page.getByRole('link', { name: 'New shipment' }).click();
  await expect(page.getByRole('heading', { name: 'New shipment', level: 1 })).toBeVisible();
  await page.getByLabel('Pipeline').selectOption({ label: 'Local assembler' });
  await page.getByLabel('Name (optional)').fill(batch);
  await page.getByRole('button', { name: 'Create shipment' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(batch);
  const shipmentUrl = page.url();

  // Give access: the temporary password is shown once.
  const give = page.getByRole('form', { name: 'Give access' });
  await give.getByLabel('Contact').selectOption({ label: `${agent} · +251${phone.slice(1)}` });
  await give.getByRole('button', { name: 'Give access' }).click();
  const shown = page.getByRole('status').filter({ hasText: 'temporary password' });
  await expect(shown).toBeVisible();
  const password = (await shown.locator('p.font-mono').textContent())!.trim();
  expect(password).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  await expect(page.getByRole('list', { name: 'Outside access' })).toContainText(agent);

  // The agent, in their own browser.
  const theirs = await browser.newContext();
  const ap = await theirs.newPage();
  await signIn(ap, phone, password);
  await expect(ap).toHaveURL(/\/change-password$/);
  await ap.getByLabel('Temporary password').fill(password);
  await ap.getByLabel('New password', { exact: true }).fill('agent-own-pass');
  await ap.getByLabel('New password again').fill('agent-own-pass');
  await ap.getByRole('button', { name: 'Save password' }).click();
  const shared = ap.getByRole('list', { name: 'Shipments shared with you' });
  await expect(shared.getByRole('listitem')).toHaveCount(1);
  await expect(shared).toContainText(batch);
  await expect(ap.getByRole('link', { name: 'Contacts' })).toHaveCount(0);
  await shared.getByRole('link').click();
  await expect(ap.getByRole('heading', { level: 1 })).toContainText(batch);
  await expect(ap.getByRole('form', { name: 'Give access' })).toHaveCount(0);
  const form = ap.getByRole('form', { name: 'Record stage' });
  await form.getByLabel('Stage reached').selectOption({ label: 'Ready at assembler' });
  await form.getByRole('button', { name: 'Save stage' }).click();
  await expect(form.getByRole('status')).toContainText('Saved: Ready at assembler.');
  await theirs.close();

  // The owner sees who recorded it, and how.
  await page.goto(shipmentUrl);
  await expect(page.getByRole('list', { name: 'History' })).toContainText(`${agent}, directly`);

  // Remove the access with the app's own confirm box.
  await page.getByRole('button', { name: 'Remove access' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove access' }).click();
  await expect(page.getByText('Nobody outside has access.')).toBeVisible();
  await expect(page.getByRole('list', { name: 'History' })).toContainText('removed outside access');
});
