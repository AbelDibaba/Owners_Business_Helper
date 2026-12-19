import { expect, test, type Page } from '@playwright/test';

// Roadmap Week 5 (Day 23): a staff member raises a problem; the owner, who follows every record, sees
// the bell count change live without reloading, opens the notification (it leads to the record and is
// marked read), chooses what the record notifies them about, and marks all read (PRD ACT-3; API §10).
const n = 10_000 + Math.floor(Math.random() * 80_000);
const OWNER = { phone: '0911000001', password: 'owner-dev-pass' };

async function signIn(page: Page, phone: string, password: string) {
  await page.goto('/sign-in');
  await page.getByLabel('Phone number').fill(phone);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('the owner is notified live when staff raise a problem, opens it and chooses what notifies them', async ({ page, browser }) => {
  test.setTimeout(90_000); // two people sign in
  // A staff member in Soft Drinks Distribution, invited the way the owner would (names "E2E " are cleaned up).
  const phone = `09174${String(n).padStart(5, '0')}`;
  const name = `E2E Bell ${n}`;
  const title = `E2E Fridge broke ${n}`;
  await signIn(page, OWNER.phone, OWNER.password);
  await page.getByRole('link', { name: 'Businesses' }).click();
  await page.getByRole('link', { name: /Soft Drinks Distribution/ }).click();
  await page.getByRole('button', { name: 'Invite someone' }).click();
  const invite = page.getByRole('form', { name: 'Invite someone' });
  await invite.getByLabel('Full name').fill(name);
  await invite.getByLabel('Phone number').fill(phone);
  await invite.getByLabel('Role').selectOption({ label: 'Staff' });
  await invite.getByRole('button', { name: 'Invite', exact: true }).click();
  const temporary = (await page.getByLabel('Temporary password').textContent())!.trim();
  await page.getByRole('button', { name: 'Done' }).click();

  // The owner waits on Today; read everything first so the bell starts at zero.
  await page.goto('/notifications');
  const count = page.getByText(/^\d+ unread$/);
  await expect(count).toBeVisible();
  if ((await count.textContent()) !== '0 unread') await page.getByRole('button', { name: 'Mark all read' }).click();
  await expect(page.getByText('0 unread')).toBeVisible();
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  const bell = page.getByRole('banner').getByRole('link', { name: /^Notifications/ });
  await expect(bell).toHaveAccessibleName('Notifications');

  const theirs = await browser.newContext();
  const staff = await theirs.newPage();
  await signIn(staff, phone, temporary);
  await expect(staff).toHaveURL(/\/change-password$/);
  await staff.getByLabel('Temporary password').fill(temporary);
  await staff.getByLabel('New password', { exact: true }).fill('staff-own-pass');
  await staff.getByLabel('New password again').fill('staff-own-pass');
  await staff.getByRole('button', { name: 'Save password' }).click();
  await expect(staff.getByRole('list', { name: 'Your businesses' })).toBeVisible();
  await staff.goto('/escalations/new');
  await staff.getByRole('radio', { name: 'Problem' }).check();
  await staff.getByLabel('Short title').fill(title);
  await staff.getByRole('button', { name: 'Send to the owner' }).click();
  await expect(staff.getByRole('heading', { name: title })).toBeVisible();
  await theirs.close();

  // Live: the owner's bell changes without a reload.
  await expect(bell).toHaveAccessibleName(/Notifications: \d+ unread/);
  await bell.click();
  const list = page.getByRole('list', { name: 'Notifications' });
  const item = list.getByRole('listitem').filter({ hasText: title });
  await expect(item).toContainText(name);
  await expect(item).toContainText('unread');
  await item.getByRole('button').click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();

  // On the record: notify me about nothing more here; the choice stays.
  const notify = page.getByLabel('Notify me about');
  await expect(notify.locator('option:checked')).toHaveText('All entries');
  await notify.selectOption({ label: 'Nothing' });
  await page.reload();
  await expect(page.getByLabel('Notify me about').locator('option:checked')).toHaveText('Nothing');

  await page.goto('/notifications');
  await expect(list.getByRole('listitem').filter({ hasText: title })).not.toContainText('unread');
  await expect(count).toBeVisible();
  if ((await count.textContent()) !== '0 unread') await page.getByRole('button', { name: 'Mark all read' }).click();
  await expect(page.getByText('0 unread')).toBeVisible();
});

// Day 24: the person's notification settings. The test server has no Telegram bot, so the page says so;
// quiet hours are saved and stay after a reload (API §10 `/notification-preferences`).
test('the owner sets quiet hours in notification settings', async ({ page }) => {
  await signIn(page, OWNER.phone, OWNER.password);
  await page.getByRole('banner').getByRole('link', { name: /^Notifications/ }).click();
  await expect(page.getByRole('heading', { name: 'Notification settings' })).toBeVisible();
  await expect(page.getByText('Not connected')).toBeVisible();
  await expect(page.getByText('Telegram is not set up on this server yet.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect Telegram' })).toHaveCount(0);

  const quiet = page.getByRole('switch', { name: 'Quiet hours' });
  if (await quiet.isChecked()) { // left on by an earlier run
    await quiet.click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
  }
  await quiet.click();
  await page.getByLabel('From').fill('21:30');
  await page.getByLabel('To').fill('06:45');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved.')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('switch', { name: 'Quiet hours' })).toBeChecked();
  await expect(page.getByLabel('From')).toHaveValue('21:30');
  await expect(page.getByLabel('To')).toHaveValue('06:45');
  await page.getByRole('switch', { name: 'Quiet hours' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
});
