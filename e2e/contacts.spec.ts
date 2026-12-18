import { expect, test, type Page } from '@playwright/test';

// Roadmap Week 3 (Day 13): the owner adds a transporter, is warned when the same phone is entered
// again (and saves anyway), records money paid to him, and sees it on the contact (PRD CON-1).
const n = 10_000 + Math.floor(Math.random() * 80_000);
const name = `E2E Transporter ${n}`;
const phone = `0917${String(n).padStart(6, '0')}`;

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Phone number').fill('0911000001');
  await page.getByLabel('Password').fill('owner-dev-pass');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('link', { name: 'More' })).toBeVisible();
}

async function addContact(page: Page, contactName: string) {
  await page.getByRole('link', { name: 'Add contact' }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(contactName);
  await page.getByRole('combobox', { name: 'Type', exact: true }).selectOption({ label: 'Transporter' });
  await page.getByRole('textbox', { name: /^Phone/ }).fill(phone);
  await page.getByLabel('Town').fill('Hawassa');
  await page.getByRole('button', { name: 'Save contact' }).click();
}

test('the owner adds a contact, is warned about the same phone, and sees money paid to them', async ({ page }) => {
  await signIn(page);
  await page.goto('/more');
  await page.getByRole('link', { name: 'Contacts' }).click();
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'Soft Drinks Distribution' });

  await addContact(page, name);
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  await expect(page.getByText('Transporter · Hawassa')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Call' })).toHaveAttribute('href', `tel:+251${phone.slice(1)}`);

  // The same phone again: the app's own confirm box names the existing contact.
  await page.getByRole('link', { name: '← Contacts' }).click();
  await addContact(page, `${name} B`);
  const ask = page.getByRole('alertdialog', { name: 'This phone is already saved' });
  await expect(ask).toContainText(name);
  await ask.getByRole('button', { name: 'Save anyway' }).click();
  await expect(page.getByRole('heading', { name: `${name} B`, level: 1 })).toBeVisible();

  // Search finds both by phone.
  await page.getByRole('link', { name: '← Contacts' }).click();
  await page.getByRole('searchbox').fill(phone);
  await expect(page.getByRole('list', { name: 'Contacts list' }).getByRole('listitem')).toHaveCount(2);

  // Money paid to the first one shows on the contact.
  await page.goto('/money/new');
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'Soft Drinks Distribution' });
  await page.getByRole('group', { name: 'Money in or out' }).getByRole('button', { name: 'Out' }).click();
  await page.getByLabel('Amount').fill(String(n));
  await page.getByLabel('Paid to').selectOption({ label: name });
  await page.getByLabel('Note (optional)').fill(`E2E transport ${n}`);
  await page.getByRole('button', { name: 'Save entry' }).click();
  await expect(page).toHaveURL(/\/money\?day=/);

  await page.goto('/contacts');
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'Soft Drinks Distribution' });
  await page.getByRole('searchbox').fill(phone);
  const rows = page.getByRole('list', { name: 'Contacts list' }).getByRole('link');
  await rows.filter({ hasText: name }).filter({ hasNotText: `${name} B` }).click();
  const money = page.getByRole('list', { name: 'Money entries with this contact' });
  await expect(money).toContainText(`−${n.toLocaleString('en-US')} ETB`);

  // Tidy up: archive the entry and both contacts.
  await money.getByRole('link').first().click();
  await page.getByRole('button', { name: 'Archive entry' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Archive entry' }).click();
  for (const who of [name, `${name} B`]) {
    await page.goto('/contacts');
    await page.getByRole('main').getByLabel('Business').selectOption({ label: 'Soft Drinks Distribution' });
    await page.getByRole('searchbox').fill(who);
    const link = page.getByRole('list', { name: 'Contacts list' }).getByRole('link').filter({ hasText: who });
    await (who === name ? link.filter({ hasNotText: `${name} B` }) : link).click();
    await page.getByRole('button', { name: 'Archive contact' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Archive contact' }).click();
    await expect(page).toHaveURL(/\/contacts\?space=/);
  }
});
