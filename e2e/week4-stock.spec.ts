import { expect, test, type Page } from '@playwright/test';

// Roadmap Week 4 "Done when" (first half, Day 19): a batch can go from order to "in stock" by either
// path: an import order tracked in "Import from China", received in two parts, and a local purchase
// tracked in "Local assembler", received at once. Then bajajs pasted in bulk (a repeated chassis number
// is marked before saving), one given to a dealer and sold, and the Today card (PRD EV steps 1, 3 and 5,
// UNT-1, principle 9).
const n = 10_000 + Math.floor(Math.random() * 80_000);
const store = `E2E Store ${n}`;
const supplier = `E2E Supplier ${n}`;

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Phone number').fill('0911000001');
  await page.getByLabel('Password').fill('owner-dev-pass');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('link', { name: 'More' })).toBeVisible();
}


async function newOrder(page: Page, sourcing: string, pipeline: string, quantity: string) {
  await page.goto('/purchase-orders/new');
  await expect(page.getByRole('heading', { name: 'New purchase order' })).toBeVisible();
  await page.getByLabel('Supplier').selectOption({ label: supplier });
  await page.getByLabel('Sourcing').selectOption({ label: sourcing });
  await page.getByLabel('Model, line 1').selectOption({ label: 'Passenger e-bajaj' });
  await page.getByLabel('Quantity, line 1').fill(quantity);
  await expect(page.getByLabel('Track with').locator('option:checked')).toHaveText(pipeline);
  await page.getByRole('button', { name: 'Save order' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(supplier);
}

async function receive(page: Page, quantity: string, numbers = '') {
  await page.getByRole('button', { name: 'Receive into stock' }).click();
  const form = page.getByRole('form', { name: 'Receive into stock' });
  await form.getByLabel('Location').selectOption({ label: store });
  await form.getByLabel(/^How many Passenger e-bajaj arrived/).fill(quantity);
  if (numbers) await form.getByLabel('Numbers for Passenger e-bajaj (optional)').fill(numbers);
  await form.getByRole('button', { name: /^Receive \d+ bajaj/ }).click();
  await expect(form).toHaveCount(0);
}

test.beforeAll(async ({ browser }) => {
  // A store and a supplier to receive into and buy from, added the way a person would.
  const page = await browser.newPage();
  await signIn(page);
  await page.goto('/businesses');
  await page.getByRole('main').getByRole('link', { name: 'Sanpolo EV' }).first().click();
  await page.getByLabel('Location name').fill(store);
  await page.getByRole('button', { name: 'Add location' }).click();
  await expect(page.getByRole('list', { name: 'Locations' })).toContainText(store);
  await page.goto('/contacts');
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'Sanpolo EV' });
  await page.getByRole('link', { name: 'Add contact' }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(supplier);
  await page.getByRole('combobox', { name: 'Type', exact: true }).selectOption({ label: 'Supplier' });
  await page.getByRole('button', { name: 'Save contact' }).click();
  await expect(page.getByRole('heading', { name: supplier, level: 1 })).toBeVisible();
  await page.close();
});

test('import path: an order tracked in "Import from China" is received in two parts', async ({ page }) => {
  await signIn(page);
  await newOrder(page, 'Import', 'Import from China', '2');
  await receive(page, '1', `E2E${n}I1, M-I1, B-I1`);
  await expect(page.getByText('1 of 2 received')).toBeVisible();
  await expect(page.getByText('1 bajaj still to arrive.')).toBeVisible();
  await receive(page, '1');
  await expect(page.getByText('Received', { exact: true })).toBeVisible();
  await expect(page.getByText('2 of 2 received')).toBeVisible();
  await expect(page.getByRole('list', { name: 'History' })).toContainText('received everything');

  // The shipment is done, and its bajajs are in stock at the store.
  await page.getByRole('link', { name: /^SH-\d+/ }).click();
  await expect(page.getByText('Done', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'See the bajajs of this shipment' }).click();
  const list = page.getByRole('list', { name: 'Bajaj list' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(list).toContainText(`E2E${n}I1`);
  await expect(list).toContainText(store);
});

test('local path: a local purchase tracked in "Local assembler" goes to stock at once', async ({ page }) => {
  await signIn(page);
  await newOrder(page, 'Local purchase', 'Local assembler', '1');
  await receive(page, '1', `E2E${n}L1`);
  await expect(page.getByText('Received', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'See the bajajs from this order' }).click();
  await expect(page.getByRole('list', { name: 'Bajaj list' })).toContainText(`E2E${n}L1`);
});

test('bajajs pasted in bulk; one goes to a dealer and is sold; the Today card counts them', async ({ page }) => {
  await signIn(page);
  await page.goto('/more');
  await page.getByRole('link', { name: 'Bajajs' }).click();
  await page.getByRole('link', { name: 'Add many' }).click();
  await expect(page.getByRole('heading', { name: 'Add many bajajs' })).toBeVisible();
  await page.getByLabel('Model').selectOption({ label: 'Cargo e-bajaj' });
  await page.getByLabel('Location').selectOption({ label: store });
  const paste = page.getByLabel('Numbers, one bajaj per line');
  await paste.fill(`e2e${n}b1, m-b1, bt-b1\nE2E${n}B2\tM-B2\nE2E${n}B1`);
  const preview = page.getByRole('table', { name: 'Preview: 3 bajajs' });
  await expect(preview.getByRole('row').nth(1)).toContainText(`E2E${n}B1`);
  await expect(preview.getByRole('row').nth(3)).toContainText('Same chassis as an earlier line');
  await page.getByRole('button', { name: 'Save 3 bajajs' }).click();
  await expect(page.getByText('Some chassis numbers repeat: see the marked lines.')).toBeVisible();
  await paste.fill(`E2E${n}B1, M-B1, BT-B1\nE2E${n}B2\tM-B2`);
  await page.getByRole('button', { name: 'Save 2 bajajs' }).click();

  await expect(page.getByRole('heading', { name: 'Bajajs', level: 1 })).toBeVisible();
  await page.getByLabel('Find a number').fill('BT-B1');
  await page.getByLabel('Find a number').press('Enter');
  const list = page.getByRole('list', { name: 'Bajaj list' });
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await list.getByRole('link').first().click();
  await expect(page.getByRole('heading', { name: `E2E${n}B1`, level: 1 })).toBeVisible();

  const move = page.getByRole('form', { name: 'Move or sell' });
  await move.getByRole('combobox', { name: 'What happened', exact: true }).selectOption({ label: 'Given to a dealer' });
  await move.getByRole('combobox', { name: 'Dealer', exact: true }).selectOption({ label: supplier });
  await move.getByRole('button', { name: 'Give to dealer' }).click();
  await expect(page.getByText(`With ${supplier}`)).toBeVisible();
  await move.getByRole('combobox', { name: 'What happened', exact: true }).selectOption({ label: 'Sold' });
  await move.getByLabel('Sale price (optional)').fill('480000');
  await move.getByRole('button', { name: 'Mark sold' }).click();
  const moves = page.getByRole('list', { name: 'Where it has been' });
  await expect(moves.getByRole('listitem')).toHaveCount(3);
  await expect(moves.getByRole('listitem').first()).toContainText('Sold');
  await expect(moves.getByRole('listitem').first()).toContainText('480,000');

  await page.goto('/');
  const card = page.getByRole('list', { name: 'Bajajs' });
  await expect(card).toBeVisible();
  await expect(card.getByRole('link', { name: /In stock/ })).toBeVisible();
  await expect(card.getByRole('link', { name: /Sold/ })).toBeVisible();
});
