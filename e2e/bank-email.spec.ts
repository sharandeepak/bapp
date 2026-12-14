import { expect, test } from './fixtures';
import { seedApp } from './seed';

// SPEC.md section 5, bank email, on web (.scratch/bank-email/spec.md stories 34, 65 and 66): the dev
// panel drops an HDFC alert into the fake mailbox, Refresh fetches it, and the scan places it.
const LINK = 'upi://pay?pa=sharmatea@ybl&pn=Sharma%20Tea%20Stall&mc=5812';

test.describe('Bank email', () => {
  test('a ₹200 payment is confirmed by its bank email after Refresh', async ({ page }) => {
    await seedApp(page);
    await page.getByRole('button', { name: 'Scan and pay' }).click();
    await page.getByTestId('scan-link-input').fill(LINK);
    await page.getByTestId('scan-link-submit').click();
    await expect(page.getByTestId('pay-screen')).toBeVisible();
    await page.getByTestId('pay-amount').fill('200');
    await page.getByRole('button', { name: 'Pay ₹200 with GPay' }).click();
    await page.getByTestId('pay-done').click();
    await expect(page.getByTestId('home-screen')).toBeVisible();

    // The email sits in the mailbox until Refresh fetches it.
    await page.getByTestId('notif-simulator-open').click();
    await page.getByTestId('email-simulate').click();
    await expect(page.getByTestId('email-simulator-status')).toHaveText('Bank email in the fake mailbox. Tap Refresh.');
    await page.getByTestId('notif-simulator-close').click();
    await expect(page.getByTestId('sms-simulator')).toContainText('₹200 to Sharma Tea Stall');

    await page.getByTestId('home-refresh').click();
    await expect(page.getByTestId('payment-toast')).toHaveText('₹200 paid from Food. ₹800 left.');
    await expect(page.getByTestId('sms-simulator')).toHaveCount(0);
  });

  test('an outside payment to an unknown payee lands in To review after Refresh', async ({ page }) => {
    await seedApp(page);
    await page.getByTestId('notif-simulator-open').click();
    await page.getByTestId('email-simulate').click();
    await expect(page.getByTestId('email-simulator-status')).toHaveText('Bank email in the fake mailbox. Tap Refresh.');
    await page.getByTestId('notif-simulator-close').click();

    await page.getByTestId('nav-review').click();
    await expect(page.getByTestId('review-empty')).toBeVisible();
    await page.getByTestId('review-refresh').click();
    const card = page.getByTestId(/^review-card-e-web-/);
    await expect(card).toContainText('RAVI KUMAR');
    await expect(card).toContainText('HDFC Bank · XX4321');
    await expect(card).toContainText('₹85');
  });
});
