import { expect, test } from './fixtures';
import { seedApp } from './seed';

// SPEC.md P1 "done when": create wallets, see the first credit, add an expense, filter entries by
// direction and date. Seeds through /dev/seed (design sample wallets).
// TODO: once PR7's onboarding UI is on master, add one test that onboards through the UI; keep
// the seed here for speed.
test.describe('Wallets', () => {
  test('adds an expense, filters it in wallet detail and sees it on Home', async ({ page }) => {
    await seedApp(page);
    await expect(page.getByTestId('home-left')).toHaveText('₹5,300 left this month');

    // Wallet detail: the first credit is there.
    await page.getByTestId('wallet-tile-Food').click();
    const detail = page.getByTestId('wallet-detail-screen');
    await expect(detail).toBeVisible();
    await expect(detail.getByText('Monthly top-up')).toBeVisible();

    // Add expense from the hero.
    await detail.getByRole('button', { name: 'Add expense' }).click();
    const sheet = page.getByTestId('add-expense-screen');
    await expect(sheet).toBeVisible();
    await sheet.getByLabel('Amount').fill('120');
    await sheet.getByLabel('Note').fill('Coffee');
    await sheet.getByTestId('expense-submit').click();

    await expect(detail.getByText('Coffee')).toBeVisible();
    await expect(page.getByTestId('detail-summary')).toHaveText('In ₹1,000. Out ₹120.');

    // Direction filter.
    await detail.getByRole('tab', { name: 'Money in' }).click();
    await expect(detail.getByText('Coffee')).toHaveCount(0);
    await expect(detail.getByText('Monthly top-up')).toBeVisible();
    await detail.getByRole('tab', { name: 'Money out' }).click();
    await expect(detail.getByText('Coffee')).toBeVisible();
    await expect(detail.getByText('Monthly top-up')).toHaveCount(0);

    // Date filter: last month is empty, this month shows the expense again.
    await page.getByTestId('detail-range').click();
    await page.getByText('Last month', { exact: true }).click();
    await expect(page.getByTestId('detail-empty')).toBeVisible();
    await expect(page.getByText('No entries in this range')).toBeVisible();
    await page.getByTestId('detail-range').click();
    await page.getByText('This month', { exact: true }).last().click();
    await expect(detail.getByText('Coffee')).toBeVisible();

    // Home: the balance and Recent card include it.
    await detail.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByTestId('home-left')).toHaveText('₹5,180 left this month');
    await expect(page.getByTestId('recent-card').getByText('Coffee')).toBeVisible();
  });
});
