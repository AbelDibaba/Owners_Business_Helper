import { expect, test, type Page } from '@playwright/test';

// Roadmap Week 4 (Day 17): an import purchase order starts a shipment; stages are recorded as news
// arrives (skipping allowed, a stage recorded twice is refused with who recorded it); a local batch
// goes through "Local assembler" to done; bajaj models in settings (PRD EV steps 1, 3 and 5, PIP-1,
// CNF-1, CNF-2).
const n = 10_000 + Math.floor(Math.random() * 80_000);

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Phone number').fill('0911000001');
  await page.getByLabel('Password').fill('owner-dev-pass');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('link', { name: 'More' })).toBeVisible();
}

async function recordStage(page: Page, stage: string | null, toldBy?: string) {
  const form = page.getByRole('form', { name: 'Record stage' });
  if (stage) await form.getByLabel('Stage reached').selectOption({ label: stage });
  if (toldBy) await form.getByLabel('Who told you?').selectOption({ label: toldBy });
  await form.getByRole('button', { name: 'Save stage' }).click();
  return form;
}

test('an import order starts a shipment; stages may be skipped; the same stage twice is refused', async ({ page }) => {
  const supplier = `E2E Exporter ${n}`;
  await signIn(page);
  await page.goto('/contacts');
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'Sanpolo EV' });
  await page.getByRole('link', { name: 'Add contact' }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(supplier);
  await page.getByRole('combobox', { name: 'Type', exact: true }).selectOption({ label: 'Supplier' });
  await page.getByRole('button', { name: 'Save contact' }).click();
  await expect(page.getByRole('heading', { name: supplier, level: 1 })).toBeVisible();

  await page.goto('/more');
  await page.getByRole('link', { name: 'Purchase orders' }).click();
  await page.getByRole('link', { name: 'New order' }).click();
  await page.getByLabel('Supplier').selectOption({ label: supplier });
  await expect(page.getByLabel('Sourcing')).toHaveValue('import');
  await page.getByLabel('Model, line 1').selectOption({ label: 'Passenger e-bajaj' });
  await page.getByLabel('Quantity, line 1').fill('2');
  await expect(page.getByText('Total: 900,000 ETB')).toBeVisible();
  // Import suggests the "Import from China" pipeline.
  await expect(page.getByLabel('Track with').locator('option:checked')).toHaveText('Import from China');
  await page.getByRole('button', { name: 'Save order' }).click();

  await expect(page.getByRole('heading', { level: 1 })).toContainText(supplier);
  await page.getByRole('link', { name: /^SH-\d+/ }).click();
  const stages = page.getByRole('list', { name: 'Stages' }).getByRole('listitem');
  await expect(stages).toHaveCount(9);

  // The first stage is suggested; the clearing agent told us by phone.
  const form = await recordStage(page, null, 'Kidus Clearing');
  await expect(form.getByRole('status')).toHaveText('Saved: In production.');
  await expect(stages.filter({ hasText: 'In production' })).toContainText('told by Kidus Clearing');

  // At Modjo before the stages in between: saved, with a warning.
  await recordStage(page, 'At Modjo');
  await expect(form.getByRole('status')).toContainText('Skipped so far: Shipped from China, At Djibouti, In transit.');
  await expect(stages.filter({ hasText: 'At Modjo' })).toContainText('Now here');

  // At Modjo again: the first entry stands, and the person sees it on the conflict screen (Day 18).
  await recordStage(page, 'At Modjo (recorded)');
  const clash = page.getByRole('alertdialog', { name: '“At Modjo” is already recorded' });
  await expect(clash).toBeVisible();
  await clash.getByRole('button', { name: 'Keep it, save nothing' }).click();
  await expect(clash).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'History' })).toContainText('recorded a stage');

  // Cancel the shipment and its order with the app's own confirm box.
  await page.getByRole('button', { name: 'Cancel shipment' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel shipment' }).click();
  await expect(page.getByRole('button', { name: 'Bring back' })).toBeVisible();
  await page.getByRole('link', { name: /^From order PO-/ }).click();
  await page.getByRole('button', { name: 'Cancel order' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel order' }).click();
  await expect(page.getByRole('button', { name: 'Reopen order' })).toBeVisible();
});

test('a local batch without an order goes through Local assembler to done; models in settings', async ({ page }) => {
  await signIn(page);
  await page.goto('/businesses');
  await page.getByRole('list', { name: 'Businesses' }).getByRole('link').filter({ hasText: 'Sanpolo EV' }).first().click();
  const models = page.getByRole('list', { name: 'Models' });
  await expect(models).toContainText('Passenger e-bajaj');
  await page.getByRole('button', { name: 'Add model' }).click();
  await page.getByLabel('Name', { exact: true }).last().fill(`E2E Model ${n}`);
  await page.getByLabel('Usual price (ETB)').fill('1000');
  await page.getByRole('button', { name: 'Save model' }).click();
  await expect(models).toContainText(`E2E Model ${n}`);
  await page.getByRole('button', { name: `Archive E2E Model ${n}` }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Archive' }).click();
  await expect(models).not.toContainText(`E2E Model ${n}`);

  await page.goto('/shipments');
  await expect(page.getByRole('combobox', { name: 'Pipeline' })).toBeVisible();
  await page.getByRole('link', { name: 'New shipment' }).click();
  await expect(page.getByRole('heading', { name: 'New shipment', level: 1 })).toBeVisible();
  await page.getByLabel('Pipeline').selectOption({ label: 'Local assembler' });
  await page.getByLabel('Name (optional)').fill(`E2E local batch ${n}`);
  await page.getByRole('button', { name: 'Create shipment' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`E2E local batch ${n}`);
  await expect(page.getByRole('list', { name: 'Stages' }).getByRole('listitem')).toHaveCount(3);

  await recordStage(page, 'Delivered');
  await expect(page.getByText('Done', { exact: true }).first()).toBeVisible();
  await page.getByRole('link', { name: '← Shipments' }).click();
  await page.getByLabel('Show').selectOption({ label: 'Done' });
  await expect(page.getByRole('list', { name: 'Shipment list' })).toContainText(`E2E local batch ${n}`);
});
