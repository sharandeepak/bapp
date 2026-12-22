import { NOTIFICATION_READING } from '../src/lib/features';
import { expect, test } from './fixtures';
import { seedApp } from './seed';

// .scratch/payment-signals/spec.md, stories 6 and 29 on web: the dev panel simulates a GPay
// notification for a ₹120 Swiggy payment (brand: Food), then the bank SMS for the same payment.
// The duplicate rule keeps it one entry. Needs SignalSimulatorPanel mounted in the app lifecycle.
test.describe('UPI notification and bank SMS for one payment', () => {
  test.skip(!NOTIFICATION_READING, 'Notification reading is off (SPEC.md D25)');

  test('makes one Food entry', async ({ page }) => {
    await seedApp(page);
    await expect(page.getByTestId('summary-card')).toContainText('₹5,300');

    await page.getByTestId('notif-simulator-open').click();
    await page.getByTestId('notif-simulate').click();
    await expect(page.getByTestId('notif-simulator-status')).toHaveText('1 entry added');
    await expect(page.getByTestId('summary-card')).toContainText('₹5,180');

    await page.getByTestId('notif-simulate-sms').click();
    await expect(page.getByTestId('notif-simulator-status')).toHaveText('joined an existing entry');
    await page.getByTestId('notif-simulator-close').click();

    // Still one ₹120 spend: the SMS joined the notification's entry.
    await expect(page.getByTestId('summary-card')).toContainText('₹5,180');
    await expect(page.getByTestId('recent-card').getByText('Swiggy')).toHaveCount(1);
  });
});
