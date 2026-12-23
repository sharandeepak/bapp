import { expect, test } from './fixtures';
import { seedApp } from './seed';

// SPEC.md section 8, "Category check". A development build on web reads a made-up month of
// bank email (src/repositories/mail/samples.ts).
test.describe('Payee categories', () => {
  test('Category check opens from Background checks and a wrong mark lowers the score', async ({ page }) => {
    await seedApp(page);
    await page.goto('/settings/background-checks');
    await page.getByTestId('category-check-open').click();
    const screen = page.getByTestId('category-check-screen');
    await expect(screen.getByTestId('check-sure')).toContainText('100%');
    await expect(screen.getByTestId('check-likely')).toContainText('2 of 2 payments');

    await screen.getByTestId('check-shop-uber india systems').click();
    await expect(screen.getByTestId('check-shop-uber india systems')).toHaveAttribute('aria-checked', 'true');
    await expect(screen.getByTestId('check-sure')).toContainText('13 of 15 payments');
  });

  test('Pay preselects a wallet from a shop-type word', async ({ page }) => {
    await seedApp(page);
    await page.getByRole('button', { name: 'Scan and pay' }).click();
    await page.getByTestId('scan-link-input').fill('upi://pay?pa=q88@ybl&pn=Sri%20Ganesh%20Bakery');
    await page.getByTestId('scan-link-submit').click();
    await expect(page.getByTestId('pay-from')).toHaveText('Pay from Food');
    await expect(page.getByTestId('pay-suggested')).toBeVisible();
  });
});
