import { expect, test, type Page } from '@playwright/test';

async function waitForAccountsToLoad(page: Page) {
  await expect(page.getByText('Loading your accounts')).toBeHidden();
}

async function waitForCategoriesToLoad(page: Page) {
  await expect(page.getByText('Loading your categories')).toBeHidden();
}

async function waitForDashboardToLoad(page: Page) {
  await expect(page.getByRole('heading', { name: /your monthly overview/i })).toBeVisible();
}

test('home page renders and remains usable on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await waitForDashboardToLoad(page);
  await expect(page.getByRole('navigation', { name: 'Mobile finance navigation' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Recent activity' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Start with one small step' })).toBeVisible();
  await expect(page.locator('body')).toBeVisible();
});

test('home page hydrates without browser errors', async ({ page }) => {
  const browserErrors: string[] = [];
  page.on('pageerror', (error) => browserErrors.push(error.message));

  await page.goto('/');
  await waitForDashboardToLoad(page);

  expect(browserErrors).toEqual([]);
});

test('sidebar stays fixed while the page scrolls and scrolls its own content on short viewports', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 400 });
  await page.goto('/categories');
  await waitForCategoriesToLoad(page);

  const sidebar = page.locator('.sidebar');
  expect(await sidebar.evaluate((element) => element.getBoundingClientRect().height)).toBe(400);
  expect(await sidebar.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
    true,
  );
  await page.evaluate(() => window.scrollTo(0, 320));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect(await sidebar.evaluate((element) => Math.round(element.getBoundingClientRect().top))).toBe(
    0,
  );
  await sidebar.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
  expect(await sidebar.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
});

test('transaction search keeps advanced filters out of the way until requested', async ({
  page,
}) => {
  await page.goto('/transactions');
  await expect(page.getByRole('heading', { name: 'Transactions', exact: true })).toBeVisible();

  const toggle = page.getByRole('button', { name: /filters/i });
  const typeFilter = page.getByRole('combobox', { name: 'Filter by transaction type' });
  await expect(typeFilter).toBeHidden();
  await toggle.click();
  await expect(typeFilter).toBeVisible();
  await expect(page.locator('.transaction-filter-label', { hasText: 'From date' })).toBeVisible();
  await expect(page.locator('.transaction-filter-label', { hasText: 'To date' })).toBeVisible();
  const boxBefore = await typeFilter.boundingBox();
  await typeFilter.selectOption('expense');
  const boxAfter = await typeFilter.boundingBox();
  expect(boxAfter).toEqual(boxBefore);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.transaction-filter-count')).toHaveText('1');
});

test('dark theme applies before first paint on reload without light-to-dark transition', async ({
  page,
}) => {
  await page.goto('/');
  await waitForDashboardToLoad(page);
  await page.getByRole('button', { name: /switch to dark mode/i }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme-transition', 'true');
});

test('balance visibility can be toggled without changing the dashboard layout', async ({
  page,
}) => {
  await page.goto('/');
  await waitForDashboardToLoad(page);

  const balance = page.locator('.balance-amount');
  await expect(balance).toHaveText('No accounts yet');
  await page.getByRole('button', { name: 'Hide balances' }).click();
  await expect(balance).toHaveText('Hidden');
  await page.getByRole('button', { name: 'Show balances' }).click();
  await expect(balance).toHaveText('No accounts yet');
});

test('settings is accessed from the profile menu instead of the sidebar and saves the dashboard privacy preference', async ({
  page,
}) => {
  await page.goto('/');
  await waitForDashboardToLoad(page);

  const sidebarNav = page.getByRole('navigation', { name: 'Finance sections' });
  await expect(page.locator('.topbar').getByRole('link', { name: 'Settings' })).toHaveCount(0);
  await expect(sidebarNav.getByRole('link', { name: 'Settings' })).toHaveCount(0);
  await expect(sidebarNav.getByRole('link').last()).toHaveAccessibleName('Reports');

  await page.locator('.profile-menu-trigger').click();
  await page
    .getByRole('menu', { name: 'Account options' })
    .getByRole('menuitem', { name: 'Settings' })
    .click();

  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();

  const hideAmounts = page.getByRole('switch', { name: 'Hide amounts on the overview' });
  await expect(hideAmounts).not.toBeChecked();
  await page.locator('.settings-switch').click();
  await expect(hideAmounts).toBeChecked();

  await page.goto('/');
  await waitForDashboardToLoad(page);
  await expect(page.locator('.balance-amount')).toHaveText('Hidden');
});

test('an account can be added and archived', async ({ page }) => {
  const accountName = `Playwright checking ${Date.now()}`;
  await page.goto('/accounts');
  await waitForAccountsToLoad(page);
  await expect(page.getByRole('heading', { name: 'Accounts', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add account' }).click();
  await page.getByLabel(/account name/i).fill(accountName);
  await page.getByLabel(/bank, company, or issuer/i).fill('Test Bank');
  await page.locator('input[name="latestBalance"]').fill('0.00');
  await page.getByRole('button', { name: /save account/i }).click();
  const card = page.locator('.account-card').filter({ hasText: accountName });
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Archive account' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Archive account' }).click();
  await expect(page.locator('.toast-card').getByText(`${accountName} was archived.`)).toBeVisible();
});

test('a category can be added and archived', async ({ page }) => {
  const categoryName = `Pet care ${Date.now()}`;
  await page.goto('/categories');
  await waitForCategoriesToLoad(page);
  await expect(page.getByRole('heading', { name: 'Categories', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Expenses' })).toBeVisible();
  await page.getByRole('button', { name: 'Add category' }).click();
  await page.getByLabel(/category name/i).fill(categoryName);
  await page.getByRole('button', { name: /create category/i }).click();
  await expect(page.getByText(categoryName, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: `Archive ${categoryName}` }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Archive category' }).click();
  await expect(
    page.locator('.toast-card').getByText(`${categoryName} was archived.`),
  ).toBeVisible();

  const archivedToggle = page.getByRole('switch', { name: 'Show archived' });
  await expect(archivedToggle).not.toBeChecked();
  await page.locator('.archived-toggle').click();
  await expect(archivedToggle).toBeChecked();
  await expect(page.getByText(categoryName, { exact: true })).toBeVisible();
});

test('income, expenses, and transfers update account balances', async ({ page }) => {
  const checkingName = `Ledger checking ${Date.now()}`;
  const savingsName = `Ledger savings ${Date.now()}`;
  await page.goto('/accounts');
  await waitForAccountsToLoad(page);

  await page.getByRole('button', { name: 'Add account' }).click();
  await page.getByLabel(/account name/i).fill(checkingName);
  await page.locator('input[name="latestBalance"]').fill('1000.00');
  await page.getByRole('button', { name: /save account/i }).click();
  await expect(page.getByRole('heading', { name: checkingName })).toBeVisible();

  await page.getByRole('button', { name: 'Add account' }).click();
  await page.getByLabel(/account name/i).fill(savingsName);
  await page.locator('input[name="latestBalance"]').fill('0.00');
  await page.getByRole('button', { name: /save account/i }).click();
  await expect(page.getByRole('heading', { name: savingsName })).toBeVisible();

  const accountResponse = await page.request.get('/api/accounts');
  const { accounts } = await accountResponse.json();
  const checking = accounts.find((account: { name: string }) => account.name === checkingName);
  const savings = accounts.find((account: { name: string }) => account.name === savingsName);
  const categoryResponse = await page.request.get('/api/categories');
  const { categories } = await categoryResponse.json();
  const groceries = categories.find(
    (category: { name: string; type: string }) =>
      category.name === 'Groceries' && category.type === 'expense',
  );
  const salary = categories.find(
    (category: { name: string; type: string }) =>
      category.name === 'Salary' && category.type === 'income',
  );

  await page.goto('/transactions');
  await expect(page.getByText('Loading your ledger')).toBeHidden();
  await page.getByRole('button', { name: 'Add transaction' }).click();
  await page.locator('select[name="accountId"]').selectOption(checking.id);
  await page.locator('select[name="categoryId"]').selectOption(groceries.id);
  await page.locator('input[name="amount"]').fill('25.00');
  await page.locator('input[name="description"]').fill('Playwright groceries');
  await page.getByRole('button', { name: /save transaction/i }).click();
  const groceriesTransaction = page
    .locator('.ledger-row')
    .filter({ hasText: checkingName })
    .filter({ hasText: 'Playwright groceries' });
  await expect(groceriesTransaction).toBeVisible();

  await page.getByRole('button', { name: 'Add transaction' }).click();
  await page.locator('select[name="type"]').selectOption('income');
  await page.locator('select[name="accountId"]').selectOption(checking.id);
  await page.locator('select[name="categoryId"]').selectOption(salary.id);
  await page.locator('input[name="amount"]').fill('500.00');
  await page.locator('input[name="description"]').fill('Playwright paycheck');
  await page.getByRole('button', { name: /save transaction/i }).click();
  await expect(
    page
      .locator('.ledger-row')
      .filter({ hasText: checkingName })
      .filter({ hasText: 'Playwright paycheck' }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Add transaction' }).click();
  await page.locator('select[name="type"]').selectOption('transfer');
  await page.locator('select[name="accountId"]').selectOption(checking.id);
  await page.locator('select[name="destinationAccountId"]').selectOption(savings.id);
  await page.locator('input[name="amount"]').fill('100.00');
  await page.locator('input[name="description"]').fill('Playwright savings transfer');
  await page.getByRole('button', { name: /save transaction/i }).click();
  await expect(
    page
      .locator('.ledger-row')
      .filter({ hasText: checkingName })
      .filter({ hasText: 'Playwright savings transfer' }),
  ).toBeVisible();

  await groceriesTransaction
    .getByRole('button', { name: 'Record refund for Playwright groceries' })
    .click();
  await page.locator('input[name="amount"]').fill('10.00');
  await page.locator('input[name="description"]').fill('Playwright grocery refund');
  await page.getByRole('button', { name: 'Record refund', exact: true }).click();
  await expect(
    page
      .locator('.ledger-row')
      .filter({ hasText: checkingName })
      .filter({ hasText: 'Playwright grocery refund' }),
  ).toBeVisible();

  await page.goto('/accounts');
  await waitForAccountsToLoad(page);
  const checkingCard = page.locator('.account-card').filter({ hasText: checkingName });
  const savingsCard = page.locator('.account-card').filter({ hasText: savingsName });
  await expect(checkingCard.locator('.account-card-bottom strong')).toHaveText('$1,385.00');
  await expect(savingsCard.locator('.account-card-bottom strong')).toHaveText('$100.00');
});

test('a recurring payment is recorded once and advances its due date', async ({ page }) => {
  const uniqueSuffix = Date.now();
  const checkingName = `Recurring checking ${uniqueSuffix}`;
  const scheduleName = `Playwright rent ${uniqueSuffix}`;
  await page.goto('/accounts');
  await page.getByRole('button', { name: 'Add account' }).click();
  await page.getByLabel(/account name/i).fill(checkingName);
  await page.locator('input[name="latestBalance"]').fill('1000.00');
  await page.getByRole('button', { name: /save account/i }).click();

  const accountResponse = await page.request.get('/api/accounts');
  const { accounts } = await accountResponse.json();
  const account = accounts.find((item: { name: string }) => item.name === checkingName);
  const categoryResponse = await page.request.get('/api/categories');
  const { categories } = await categoryResponse.json();
  const housing = categories.find(
    (item: { name: string; type: string }) => item.name === 'Housing' && item.type === 'expense',
  );

  await page.goto('/recurring');
  await expect(page.getByText('Loading your schedules')).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Recurring payments' })).toBeVisible();
  await page.getByRole('button', { name: 'Add a schedule' }).click();
  await page.getByLabel(/schedule name/i).fill(scheduleName);
  await page.locator('select[name="accountId"]').selectOption(account.id);
  await page.locator('select[name="categoryId"]').selectOption(housing.id);
  await page.locator('input[name="amount"]').fill('200.00');
  await page.getByRole('button', { name: /create schedule/i }).click();
  const schedule = page.locator('.recurring-card').filter({ hasText: scheduleName });
  await expect(schedule).toBeVisible();
  await schedule.getByRole('button', { name: 'Record payment' }).click();
  await expect(
    page.locator('.toast-card').getByText(`${scheduleName} was added to your transaction history.`),
  ).toBeVisible();
  await expect(schedule.getByText(/Last recorded/)).toBeVisible();
  await schedule.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Pause schedule' }).click();
  await expect(schedule.getByText('paused')).toBeVisible();
  await schedule.getByRole('button', { name: 'Resume' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Resume schedule' }).click();
  await expect(schedule.getByText('active')).toBeVisible();

  await page.goto('/accounts');
  await waitForAccountsToLoad(page);
  const accountCard = page.locator('.account-card').filter({ hasText: checkingName });
  await expect(accountCard.locator('.account-card-bottom strong')).toHaveText('$800.00');
});

test('loan payments split interest from principal and update the cash account', async ({
  page,
}) => {
  const accountName = `Loan checking ${Date.now()}`;
  const loanName = `Playwright auto loan ${Date.now()}`;
  await page.goto('/accounts');
  await waitForAccountsToLoad(page);
  await page.getByRole('button', { name: 'Add account' }).click();
  await page.getByLabel(/account name/i).fill(accountName);
  await page.locator('input[name="latestBalance"]').fill('1000.00');
  await page.getByRole('button', { name: /save account/i }).click();
  await expect(page.getByRole('heading', { name: accountName })).toBeVisible();

  const accountResponse = await page.request.get('/api/accounts');
  const { accounts } = await accountResponse.json();
  const account = accounts.find((item: { name: string }) => item.name === accountName);

  await page.goto('/loans');
  await expect(page.getByText('Loading your loans')).toBeHidden();
  await page.getByRole('button', { name: 'Add a loan' }).click();
  await page.getByLabel(/loan name/i).fill(loanName);
  await page.getByLabel(/lender/i).fill('Playwright Credit Union');
  await page.getByRole('textbox', { name: /original principal/i }).fill('1000.00');
  await page.getByLabel(/annual rate/i).fill('12');
  await page.getByLabel(/term \(months\)/i).fill('12');
  await page.getByRole('button', { name: 'Save loan' }).click();
  const loan = page.locator('.loan-card').filter({ hasText: loanName });
  await expect(loan).toBeVisible();

  await loan.getByRole('button', { name: 'Record payment' }).click();
  await loan.locator('select[name="accountId"]').selectOption(account.id);
  await loan.locator('input[name="amount"]').fill('100.00');
  await loan.getByRole('button', { name: 'Save payment' }).click();
  await expect(
    page.locator('.toast-card').getByText(`Payment recorded for ${loanName}.`),
  ).toBeVisible();
  await expect(loan.locator('.loan-card-balance strong')).toHaveText('$910.00');

  await loan.getByRole('button', { name: 'Payment history' }).click();
  await expect(loan.locator('.loan-history')).toContainText('$90.00 principal');
  await expect(loan.locator('.loan-history')).toContainText('$10.00 interest');

  const manualLoanName = `Playwright statement loan ${Date.now()}`;
  await page.getByRole('button', { name: 'Add a loan' }).click();
  await page.getByLabel(/loan name/i).fill(manualLoanName);
  await page.getByLabel(/lender/i).fill('Playwright Community Lender');
  await page.getByRole('textbox', { name: /original principal/i }).fill('50.00');
  await page.getByLabel(/interest tracking/i).selectOption('manual');
  await page.getByRole('button', { name: 'Save loan' }).click();
  const manualLoan = page.locator('.loan-card').filter({ hasText: manualLoanName });
  await expect(manualLoan).toBeVisible();
  await manualLoan.getByRole('button', { name: 'Record payment' }).click();
  await manualLoan.locator('select[name="accountId"]').selectOption(account.id);
  await manualLoan.locator('input[name="amount"]').fill('20.00');
  await manualLoan.locator('input[name="interestAmount"]').fill('2.25');
  await manualLoan.getByRole('button', { name: 'Save payment' }).click();
  await expect(
    page.locator('.toast-card').getByText(`Payment recorded for ${manualLoanName}.`),
  ).toBeVisible();
  await expect(manualLoan.locator('.loan-card-balance strong')).toHaveText('$32.25');
  await manualLoan.getByRole('button', { name: 'Payment history' }).click();
  await expect(manualLoan.locator('.loan-history')).toContainText('$17.75 principal');
  await expect(manualLoan.locator('.loan-history')).toContainText('$2.25 interest');

  await page.goto('/accounts');
  await waitForAccountsToLoad(page);
  const accountCard = page.locator('.account-card').filter({ hasText: accountName });
  await expect(accountCard.locator('.account-card-bottom strong')).toHaveText('$880.00');
});

test('reports show real ledger analytics, interactive charts, and multi-source filters', async ({
  page,
}) => {
  await page.goto('/reports');
  await expect(page.getByRole('heading', { name: 'Reports & analytics' })).toBeVisible();
  await expect(page.getByText('Preparing your report')).toBeHidden();
  await expect(page.getByRole('heading', { name: /USD/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Monthly cash flow' }).first()).toBeVisible();

  await page.getByRole('combobox', { name: 'Reporting period' }).selectOption('last-3-months');
  await expect(page.getByText(/\d{4}/).first()).toBeVisible();
  await expect(page.getByText(/Each currency is reported separately/)).toBeVisible();

  // Interactive chart mode switches
  await page.getByRole('tab', { name: 'Trend Lines' }).first().click();
  await expect(page.getByRole('tab', { name: 'Trend Lines' }).first()).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('tab', { name: 'Cumulative Net' }).first().click();
  await expect(page.getByRole('tab', { name: 'Cumulative Net' }).first()).toHaveAttribute(
    'aria-selected',
    'true',
  );

  // Multi-source filter drawer
  await page.getByRole('button', { name: /sources & filters/i }).click();
  await page.locator('.bi-slicer-drawer').getByRole('button', { name: 'Expenses' }).click();
  await expect(page.locator('.bi-slicer-toggle .transaction-filter-count')).toHaveText('1');
  await page.getByRole('button', { name: 'Reset all filters' }).click();

  // Dashboard lens tabs
  await page.getByRole('tab', { name: 'Account comparison' }).click();
  await expect(page.getByRole('heading', { name: 'Cash flow by account' }).first()).toBeVisible();
});

test('profile menu opens the profile page and moves sign out into the dropdown', async ({
  page,
}) => {
  await page.goto('/');
  await waitForDashboardToLoad(page);

  await expect(page.locator('.topbar').getByRole('button', { name: 'Sign out' })).toHaveCount(0);
  await page.locator('.profile-menu-trigger').click();
  const menu = page.getByRole('menu', { name: 'Account options' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Profile' }).click();

  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Workspace snapshot' })).toBeVisible();
});

test('accounts use recycle bin rules and show related transactions on the account detail page', async ({
  page,
}) => {
  const emptyAccountName = `Empty bin account ${Date.now()}`;
  const activeAccountName = `Detail account ${Date.now()}`;

  await page.goto('/accounts');
  await waitForAccountsToLoad(page);

  await page.getByRole('button', { name: 'Add account' }).click();
  await page.getByLabel(/account name/i).fill(emptyAccountName);
  await page.locator('input[name="latestBalance"]').fill('0.00');
  await page.getByRole('button', { name: /save account/i }).click();

  const emptyCard = page.locator('.account-card').filter({ hasText: emptyAccountName });
  await expect(emptyCard).toBeVisible();
  await emptyCard.getByRole('button', { name: `Move ${emptyAccountName} to recycle bin` }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Move to recycle bin' }).click();
  await expect(emptyCard).toBeHidden();

  await page.getByRole('tab', { name: /recycle bin/i }).click();
  const recycledEmptyCard = page.locator('.account-card').filter({ hasText: emptyAccountName });
  await expect(recycledEmptyCard).toBeVisible();
  await recycledEmptyCard.getByRole('button', { name: 'Delete permanently' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete permanently' }).click();
  await expect(recycledEmptyCard).toBeHidden();

  await page.getByRole('tab', { name: 'Accounts', exact: true }).click();
  await page.getByRole('button', { name: 'Add account' }).click();
  await page.getByLabel(/account name/i).fill(activeAccountName);
  await page.locator('input[name="latestBalance"]').fill('250.00');
  await page.getByRole('button', { name: /save account/i }).click();
  await expect(page.locator('.account-card').filter({ hasText: activeAccountName })).toBeVisible();

  const accountResponse = await page.request.get('/api/accounts');
  const { accounts } = await accountResponse.json();
  const detailAccount = accounts.find(
    (account: { name: string }) => account.name === activeAccountName,
  );
  const categoryResponse = await page.request.get('/api/categories');
  const { categories } = await categoryResponse.json();
  const groceries = categories.find(
    (category: { name: string; type: string }) =>
      category.name === 'Groceries' && category.type === 'expense',
  );

  await page.goto('/transactions');
  await expect(page.getByText('Loading your ledger')).toBeHidden();
  await page.getByRole('button', { name: 'Add transaction' }).click();
  await page.locator('select[name="accountId"]').selectOption(detailAccount.id);
  await page.locator('select[name="categoryId"]').selectOption(groceries.id);
  await page.locator('input[name="amount"]').fill('42.50');
  await page.locator('input[name="description"]').fill('Account detail coffee run');
  await page.getByRole('button', { name: /save transaction/i }).click();
  await expect(
    page
      .locator('.ledger-row')
      .filter({ hasText: activeAccountName })
      .filter({ hasText: 'Account detail coffee run' }),
  ).toBeVisible();

  await page.goto('/accounts');
  await waitForAccountsToLoad(page);
  const activeCard = page.locator('.account-card').filter({ hasText: activeAccountName });
  await activeCard
    .getByRole('button', { name: `Move ${activeAccountName} to recycle bin` })
    .click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Move to recycle bin' }).click();
  await page.getByRole('tab', { name: /recycle bin/i }).click();
  const recycledActiveCard = page.locator('.account-card').filter({ hasText: activeAccountName });
  await expect(recycledActiveCard).toBeVisible();
  await expect(recycledActiveCard.getByRole('button', { name: 'Has transactions' })).toBeDisabled();
  await recycledActiveCard.getByRole('button', { name: 'Restore' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore account' }).click();

  await page.getByRole('tab', { name: 'Accounts', exact: true }).click();
  await page
    .locator('.account-card')
    .filter({ hasText: activeAccountName })
    .getByRole('link', { name: `View details for ${activeAccountName}` })
    .click();
  await expect(page.getByRole('heading', { name: activeAccountName })).toBeVisible();
  await expect(page.getByText('Account detail coffee run')).toBeVisible();
});

test('transactions support markdown notes, detail inspection, and a change ledger', async ({
  page,
}) => {
  const accountName = `Markdown account ${Date.now()}`;
  const description = `Markdown ledger test ${Date.now()}`;

  await page.goto('/accounts');
  await waitForAccountsToLoad(page);
  await page.getByRole('button', { name: 'Add account' }).click();
  await page.getByLabel(/account name/i).fill(accountName);
  await page.locator('input[name="latestBalance"]').fill('500.00');
  await page.getByRole('button', { name: /save account/i }).click();
  await expect(page.locator('.account-card').filter({ hasText: accountName })).toBeVisible();

  const accountResponse = await page.request.get('/api/accounts');
  const { accounts } = await accountResponse.json();
  const account = accounts.find((item: { name: string }) => item.name === accountName);
  const categoryResponse = await page.request.get('/api/categories');
  const { categories } = await categoryResponse.json();
  const groceries = categories.find(
    (category: { name: string; type: string }) =>
      category.name === 'Groceries' && category.type === 'expense',
  );

  await page.goto('/transactions');
  await expect(page.getByText('Loading your ledger')).toBeHidden();
  await page.getByRole('button', { name: 'Add transaction' }).click();
  await page.locator('select[name="accountId"]').selectOption(account.id);
  await page.locator('select[name="categoryId"]').selectOption(groceries.id);
  await page.locator('input[name="amount"]').fill('33.75');
  await page.locator('input[name="description"]').fill(description);

  const notesBox = page.locator('.md-editor-textarea');
  await notesBox.fill('## Weekly market\n\n- **Organic apples**\n- `INV-404`');
  await page.getByRole('tab', { name: 'Preview' }).click();
  await expect(page.locator('.md-editor-preview h2')).toHaveText('Weekly market');
  await expect(page.locator('.md-editor-preview strong')).toHaveText('Organic apples');

  await page.getByRole('button', { name: /save transaction/i }).click();
  const row = page.locator('.ledger-row').filter({ hasText: description });
  await expect(row).toBeVisible();
  await row.getByRole('link', { name: description }).click();

  await expect(page).toHaveURL(/\/transactions\/[a-f0-9]{24}$/);
  await expect(page.getByRole('heading', { name: description })).toBeVisible();
  await expect(page.locator('.tx-notes-body h2')).toHaveText('Weekly market');
  await expect(page.getByRole('heading', { name: /change ledger/i })).toBeVisible();
  await expect(page.locator('.audit-timeline')).toContainText('Created expense transaction');

  await page.getByRole('button', { name: 'Edit details' }).click();
  await page.locator('#edit-transaction-notes').fill('## Updated market\n\n- Bread');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Save changes' }).click();

  await expect(page.locator('.tx-notes-body h2')).toHaveText('Updated market');
  await expect(page.locator('.audit-timeline')).toContainText('Updated notes');
});
