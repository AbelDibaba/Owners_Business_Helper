import { expect, test, type Page } from '@playwright/test';

// Roadmap Week 2 (Day 9): one-tap decisions on the phone and tasks (PRD ESC-2, TSK-1, ACT-1).
// Runs on the Pixel 7 profile with the dev seed (the owner, and the manager in Sanpolo EV).

async function signInAsOwner(page: Page) {
  await page.goto('/sign-in');
  await page.getByLabel('Phone number').fill('0911000001');
  await page.getByLabel('Password').fill('owner-dev-pass');
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function raise(page: Page, title: string) {
  await page.getByRole('link', { name: /^Inbox/ }).click();
  await page.getByRole('link', { name: 'Raise' }).click();
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'Sanpolo EV' });
  await page.getByLabel('Short title').fill(title);
  await page.getByRole('button', { name: 'Send to the owner' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
}

const inDays = (n: number) => {
  const d = new Date(Date.now() + n * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

test('the owner approves an escalation with one tap', async ({ page }) => {
  await signInAsOwner(page);
  const title = `E2E Buy tyres ${Date.now()}`;
  await raise(page, title);

  await page.getByLabel('Note (optional)').fill('Approved, buy from the usual supplier.');
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText(/^Approved by Owner \(dev\)/)).toBeVisible();
  await expect(page.getByRole('list', { name: 'History' })).toContainText('approved it');
  await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  // A decided escalation still takes comments (the browser tests' setup archives E2E items).
  await expect(page.getByRole('button', { name: 'Comment' })).toBeVisible();
});

test('a large amount needs a press-and-hold to approve; the Add sheet opens the forms', async ({ page }) => {
  await signInAsOwner(page);
  const title = `E2E Loan for Tigist ${Date.now()}`;
  // Raise it from the Add sheet (bottom bar "+").
  await page.getByRole('button', { name: 'Add' }).click();
  await page.getByRole('navigation', { name: 'Add' }).getByRole('link', { name: 'Escalation' }).click();
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'Sanpolo EV' });
  await page.getByLabel('Short title').fill(title);
  await page.getByLabel('Amount in ETB (optional)').fill('900,000');
  await page.getByRole('button', { name: 'Send to the owner' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();

  // Above 500,000 ETB (the default): a quick tap does nothing, holding approves.
  const hold = page.getByRole('button', { name: 'Hold to approve' });
  await hold.click();
  await expect(page.getByRole('list', { name: 'History' })).not.toContainText('approved it');
  await hold.hover();
  await page.mouse.down();
  await page.waitForTimeout(1300);
  await page.mouse.up();
  await expect(page.getByText(/^Approved by Owner \(dev\)/)).toBeVisible();
  await expect(page.getByRole('list', { name: 'History' })).toContainText('approved it');
});

test('an escalation becomes a task, which is then done', async ({ page }) => {
  await signInAsOwner(page);
  const title = `E2E Fix the showroom door ${Date.now()}`;
  await raise(page, title);

  await page.getByRole('button', { name: 'Make a task' }).click();
  await expect(page.getByLabel('What needs doing?')).toHaveValue(title);
  await page.getByLabel('Who does it?').selectOption({ label: 'Manager (dev)' });
  await page.getByLabel('Due date').fill(inDays(3));
  await page.getByRole('button', { name: 'Create the task' }).click();
  await expect(page.getByText(`Task created: ${title}`)).toBeVisible();

  await page.getByRole('link', { name: 'Open the task' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expect(page.getByRole('link', { name: /^From ES-/ })).toBeVisible();
  await expect(page.getByText('Manager (dev)')).toBeVisible();

  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByText('Started', { exact: true })).toBeVisible();
  await page.getByLabel('Note (optional)').fill('New hinges fitted.');
  await page.getByRole('button', { name: 'Mark done' }).click();
  await expect(page.getByText('Done', { exact: true })).toBeVisible();
  const history = page.getByRole('list', { name: 'History' });
  await expect(history).toContainText('created it');
  await expect(history).toContainText('marked it done');
  await expect(history).toContainText('New hinges fitted.');

  // It moved from "To do" to "Done" in the list.
  await page.getByRole('link', { name: '← Tasks' }).click();
  await expect(page.getByRole('list', { name: 'Tasks list' })).not.toContainText(title);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('list', { name: 'Tasks list' })).toContainText(title);
});

test("the owner keeps a personal task in General", async ({ page }) => {
  await signInAsOwner(page);
  const title = `E2E Renew trade licence ${Date.now()}`;
  await page.getByRole('link', { name: 'More' }).click();
  await page.getByRole('link', { name: 'Tasks', exact: true }).click();
  await page.getByRole('link', { name: 'New task' }).click();
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'General' });
  await page.getByLabel('What needs doing?').fill(title);
  await page.getByLabel('Due date').fill(inDays(1));
  await page.getByLabel('Priority').selectOption('high');
  await page.getByRole('button', { name: 'Create task' }).click();

  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expect(page.getByText(/^General · Nobody yet/)).toBeVisible();

  await page.getByRole('link', { name: '← Tasks' }).click();
  const item = page.getByRole('list', { name: 'Tasks list' }).getByRole('listitem').filter({ hasText: title });
  await expect(item).toContainText('General');
  await expect(item).toContainText('High');

  // Archive it so the sample data stays tidy.
  await item.getByRole('link').click();
  await page.getByRole('button', { name: 'Archive' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Archive' }).click();
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(page.getByRole('list', { name: 'Tasks list' })).not.toContainText(title);
});

// Day 10: "my tasks" and "overdue" (Roadmap Week 2), and the Today card.
test('an overdue task of mine shows on Today, under Mine and under Overdue', async ({ page }) => {
  await signInAsOwner(page);
  const title = `E2E Pay the clearing agent ${Date.now()}`;
  await page.getByRole('link', { name: 'More' }).click();
  await page.getByRole('link', { name: 'Tasks', exact: true }).click();
  await page.getByRole('link', { name: 'New task' }).click();
  await page.getByRole('main').getByLabel('Business').selectOption({ label: 'Sanpolo EV' });
  await page.getByLabel('What needs doing?').fill(title);
  await page.getByLabel('Who does it?').selectOption({ label: 'Owner (dev)' });
  await page.getByLabel('Due date').fill(inDays(-2));
  await page.getByRole('button', { name: 'Create task' }).click();
  await expect(page.getByText(/Overdue since/)).toBeVisible();

  await page.getByRole('link', { name: 'Today', exact: true }).click();
  const card = page.getByRole('list', { name: 'Due and overdue' });
  await expect(card).toContainText(title);
  await expect(page.getByText(/\d+ overdue ·/)).toBeVisible();

  await page.getByRole('link', { name: 'All my tasks' }).click();
  await expect(page.getByRole('button', { name: 'Mine' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('list', { name: 'Tasks list' }).getByRole('listitem').first()).toContainText(title);
  await page.getByRole('button', { name: /^Overdue/ }).click();
  await expect(page).toHaveURL(/view=overdue/);
  const item = page.getByRole('list', { name: 'Tasks list' }).getByRole('listitem').filter({ hasText: title });
  await expect(item).toContainText('Overdue since');

  // Done: it leaves the overdue list and the Today card.
  await item.getByRole('link').click();
  await page.getByRole('button', { name: 'Mark done' }).click();
  await expect(page.getByText('Done', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Due and overdue' })).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
});
