import { expect, test } from '@playwright/test';

// Roadmap Week 2 (Day 8): raise an escalation from the phone and find it in the inbox with its
// history (PRD ESC-1, ACT-1). One-tap decisions are tested in tasks.spec.ts (Day 9).
test('an urgent escalation goes to the top of the inbox and shows its history', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Phone number').fill('0911000001');
  await page.getByLabel('Password').fill('owner-dev-pass');
  await page.getByRole('button', { name: 'Sign in' }).click();

  const title = `E2E Generator broke ${Date.now()}`;
  await page.getByRole('link', { name: /^Inbox/ }).click();
  await page.getByRole('link', { name: 'Raise' }).click();
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'Sanpolo EV' });
  await page.getByRole('radio', { name: 'Problem' }).check();
  await page.getByLabel('Short title').fill(title);
  await page.getByLabel('Details').fill('The showroom generator stopped this morning.');
  await page.getByLabel('Amount in ETB (optional)').fill('45,000');
  await page.getByLabel('Priority').selectOption('urgent');
  await page.getByRole('button', { name: 'Send to the owner' }).click();

  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expect(page.getByText('45,000 ETB')).toBeVisible();
  await expect(page.getByRole('list', { name: 'History' })).toContainText('raised it');

  await page.getByRole('link', { name: '← Escalations' }).click();
  const first = page.getByRole('list', { name: 'Escalations list' }).getByRole('listitem').first();
  await expect(first).toContainText(title);
  await expect(first).toContainText('Urgent');
  await expect(first).toContainText('Sanpolo EV');

  // Withdraw it so the sample data stays tidy.
  await first.getByRole('link').click();
  // The app's own confirm box (never the browser's): "Go back" keeps it, the button confirms.
  await page.getByRole('button', { name: 'Withdraw' }).click();
  const ask = page.getByRole('alertdialog', { name: 'Withdraw this escalation?' });
  await ask.getByRole('button', { name: 'Go back' }).click();
  await expect(ask).toBeHidden();
  await expect(page.getByRole('button', { name: 'Withdraw' })).toBeVisible();
  await page.getByRole('button', { name: 'Withdraw' }).click();
  await ask.getByRole('button', { name: 'Withdraw' }).click();
  await expect(page).toHaveURL(/\/escalations$/);
  await expect(page.getByRole('list', { name: 'Escalations list' })).not.toContainText(title);
});
