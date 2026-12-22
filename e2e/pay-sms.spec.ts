import { expect, test } from './fixtures';
import { seedApp } from './seed';
import { typeAmount } from './pay';

// SPEC.md section 4 (scan, pay) and section 5 (SMS auto-confirm) on web: enter a UPI link, pay
// with the pending hold, then the web dev panel's simulated bank SMS confirms it.
const LINK = 'upi://pay?pa=sharmatea@ybl&pn=Sharma%20Tea%20Stall&mc=5812';

test.describe('Scan, pay and SMS confirm', () => {
  test('enters a UPI link, pays from Food and confirms by a simulated bank SMS', async ({ page }) => {
    await seedApp(page);

    // Scan: enter the link in the link field and submit it.
    await page.getByRole('button', { name: 'Scan and pay' }).click();
    await expect(page.getByTestId('scan-screen')).toBeVisible();
    await page.getByTestId('scan-link-input').fill(LINK);
    await page.getByTestId('scan-link-submit').click();

    // Pay: the merchant code 5812 suggests Food.
    await expect(page.getByTestId('pay-screen')).toBeVisible();
    await expect(page.getByText('Sharma Tea Stall')).toBeVisible();
    await expect(page.getByTestId('pay-from')).toHaveText('Pay from Food');
    await expect(page.getByTestId('pay-suggested')).toBeVisible();
    await typeAmount(page, '200');
    await expect(page.getByTestId('pay-wallet-Food')).toContainText('₹800 left after');
    await page.getByRole('button', { name: 'Pay ₹200 with GPay' }).click();

    // A browser cannot open GPay: the hold is saved and the overlay says what to do.
    await expect(page.getByTestId('pay-opening-text')).toHaveText('Open GPay yourself and scan the QR');
    await page.getByTestId('pay-done').click();
    await expect(page.getByTestId('home-screen')).toBeVisible();

    // The dev panel sends the bank SMS for the pending payment; the matcher confirms it.
    await expect(page.getByTestId('sms-simulator')).toContainText('₹200 to Sharma Tea Stall');
    await page.getByTestId('sms-simulate').click();
    await expect(page.getByTestId('payment-toast')).toHaveText('₹200 paid from Food. ₹800 left.');
    // Confirmed: no payment is pending, so the panel has nothing left to simulate.
    await expect(page.getByTestId('sms-simulator')).toHaveCount(0);
  });
});
