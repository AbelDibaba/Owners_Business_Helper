import { expect, test, type Page } from '@playwright/test';
import { formatEthiopian } from '../packages/shared/src/ethiopian.ts';

// Roadmap Week 5 (Day 21): the Today screen shows Money today in birr per business, with the channel
// split, and "Where I am" (remembered on this phone) narrows it to one location (PRD "Today screen";
// API GET /dashboard/today, /dashboard/money).
const n = 10_000 + Math.floor(Math.random() * 80_000);
const depot = `E2E Depot ${n}`;
const shown = n.toLocaleString('en-US');

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Phone number').fill('0911000001');
  await page.getByLabel('Password').fill('owner-dev-pass');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('link', { name: 'More' })).toBeVisible();
}

test('Money today per business; "Where I am" narrows it to a location and is remembered', async ({ page }) => {
  await signIn(page);
  await page.goto('/businesses');
  await page.getByRole('main').getByRole('link', { name: 'Soft Drinks Distribution' }).first().click();
  await page.getByLabel('Location name').fill(depot);
  await page.getByRole('button', { name: 'Add location' }).click();
  await expect(page.getByRole('list', { name: 'Locations' })).toContainText(depot);

  await page.goto('/money/new');
  await expect(page.getByRole('heading', { name: 'Record money' })).toBeVisible();
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'Soft Drinks Distribution' });
  await page.getByLabel('Amount').fill(shown);
  await page.getByText('telebirr', { exact: true }).click();
  await page.getByLabel('Location').selectOption({ label: depot });
  await page.getByLabel('Note (optional)').fill(`E2E depot sales ${n}`);
  await page.getByRole('button', { name: 'Save entry' }).click();
  await expect(page).toHaveURL(/\/money\?day=/);

  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Due and overdue' })).toBeVisible();
  const money = page.getByRole('list', { name: 'Money today' });
  const drinks = money.getByRole('listitem').filter({ hasText: 'Soft Drinks Distribution' });
  await expect(drinks).toContainText('telebirr: in');
  await expect(money.getByRole('listitem').filter({ hasText: 'Sanpolo EV' })).toHaveCount(1);

  // At the depot: only the depot's money, and only its business.
  const where = page.getByLabel('Where I am');
  await where.selectOption({ label: `Soft Drinks Distribution · ${depot}` });
  await expect(money.getByRole('listitem')).toHaveCount(1);
  await expect(money.getByRole('listitem')).toContainText(`${shown} ETB`);
  await expect(money).not.toContainText('Sanpolo EV');

  // Remembered on this phone.
  await page.reload();
  await expect(page.getByLabel('Where I am').locator('option:checked')).toHaveText(`Soft Drinks Distribution · ${depot}`);
  await page.getByLabel('Where I am').selectOption({ label: 'All locations' });
  await expect(money.getByRole('listitem').filter({ hasText: 'Sanpolo EV' })).toHaveCount(1);
});

// Day 22: one card per business with its figures, and today's date in both calendars.
test('business cards on Today, and today\'s date in both calendars', async ({ page }) => {
  await signIn(page);
  await page.getByLabel('Where I am').selectOption({ label: 'All locations' }).catch(() => {});
  const addisToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Addis_Ababa' }).format(new Date());
  await expect(page.getByRole('main')).toContainText(formatEthiopian(addisToday));

  const cards = page.getByRole('list', { name: 'Your businesses' }).locator(':scope > li');
  await expect(cards).toHaveCount(3);
  const ev = page.getByRole('list', { name: 'Sanpolo EV figures' });
  await expect(ev).toContainText(/\d+ open escalations?/);
  await expect(ev).toContainText(/\d+ overdue tasks?/);
  const drinks = cards.filter({ hasText: 'Soft Drinks Distribution' });
  await expect(drinks).toContainText('This week:');
  // Pipelines and units are off for Soft Drinks: no shipment or bajaj figures there.
  await expect(drinks.getByRole('list', { name: 'Bajajs' })).toHaveCount(0);
});
