import { expect, test } from '@playwright/test';

test('home page renders and remains usable on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  await expect(page.getByRole('heading', { name: /good morning, sarah/i })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Mobile finance navigation' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Recent activity' })).toBeVisible();
  await expect(page.getByText('SAMPLE DASHBOARD')).toBeVisible();
  await expect(page.locator('body')).toBeVisible();
});

test('balance visibility can be toggled without changing the dashboard layout', async ({
  page,
}) => {
  await page.goto('/');

  const balance = page.locator('.balance-amount');
  await expect(balance).toContainText('$18,420.50');
  await page.getByRole('button', { name: 'Hide balances' }).click();
  await expect(balance).toHaveText('â€¢â€¢â€¢â€¢â€¢â€¢');
  await page.getByRole('button', { name: 'Show balances' }).click();
  await expect(balance).toContainText('$18,420.50');
});
