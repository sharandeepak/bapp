import { expect, test } from './fixtures';
import { seedApp } from './seed';

// SPEC.md section 15: a subscription added by hand, kept, then cancelled in two steps. Reminders,
// alarms and the calendar need an Android phone; web shows them as "Android app only".
test('adds a trial, keeps it, then stops it in two steps', async ({ page }) => {
  await seedApp(page);
  await page.getByTestId('nav-subscriptions').click();
  await expect(page.getByTestId('subscriptions-empty')).toContainText('Nothing on the runway');

  await page.getByTestId('subscriptions-empty-add').click();
  await page.getByTestId('service-search').fill('spot');
  await page.getByTestId('service-spotify').click();
  await page.getByTestId('subscription-save').click();
  await expect(page.getByTestId('subscription-error')).toHaveText('Pick the next charge date.');
  await page.getByLabel('Free trial').first().click();
  await page.getByTestId('subscription-day').click();
  await page.getByTestId('trial-7 days').click();
  await expect(page.getByTestId('subscription-error')).toHaveCount(0);
  await page.getByTestId('subscription-app').click();
  await page.getByTestId('upi-app-sheet').getByText('GPay').click();
  await page.getByTestId('subscription-save').click();

  const upNext = page.getByTestId('up-next');
  await expect(upNext).toContainText('Spotify');
  await expect(upNext).toContainText('of free trial left. Then ₹119 a month.');
  await expect(page.getByTestId('subscriptions-headline')).toHaveText('₹119 a month across 1 plan');
  await page.getByTestId('lens-month').click();
  await expect(page.getByTestId('month-dial')).toBeVisible();
  await page.getByTestId('lens-spend').click();
  await expect(page.getByTestId('spend-months')).toBeVisible();
  await expect(page.getByTestId('spend-chart')).toBeVisible();
  await page.getByTestId('lens-runway').click();
  await expect(page.getByTestId('runway-empty')).toHaveText('Nothing else is coming up.');

  await page.getByTestId('up-next-keep').click();
  await expect(page.getByTestId('subscriptions-toast')).toContainText('Kept.');
  await page.getByTestId('stop-Spotify').click();
  await expect(page.getByTestId('kept-note')).toBeVisible();
  await expect(page.getByTestId('detail-cancel')).toHaveCount(0);
  // The dock leaves, but a kept plan can still be stopped.
  await expect(page.getByTestId('detail-cancel-kept')).toBeVisible();

  // A new date is a new charge, so bapp asks again.
  await page.getByTestId('subscription-edit').click();
  await page.getByTestId('subscription-day').click();
  await page.getByTestId('trial-14 days').click();
  await page.getByTestId('subscription-save').click();
  await page.getByTestId('detail-cancel').click();
  await page.getByTestId('step-merchant').click();
  await page.getByTestId('cancel-done').click();
  await expect(page.getByTestId('subscription-hero')).toContainText('Stopped');
  await expect(page.getByTestId('autopay-open')).toContainText('AutoPay still open in GPay');
  await page.getByTestId('autopay-revoked').click();
  await expect(page.getByTestId('autopay-open')).toHaveCount(0);

  await page.getByTestId('subscription-delete').click();
  await page.getByTestId('delete-confirm').click();
  await expect(page.getByTestId('subscriptions-empty')).toBeVisible();
});

test('closing the form while it saves leaves you on the tab', async ({ page }) => {
  await seedApp(page);
  await page.getByTestId('nav-subscriptions').click();
  await page.getByTestId('subscriptions-empty-add').click();
  await page.getByTestId('service-spotify').click();
  await page.getByLabel('Free trial').first().click();
  await page.getByTestId('subscription-day').click();
  await page.getByTestId('trial-7 days').click();
  // Both taps in one frame: the save must not close a second screen.
  await page.evaluate(() => {
    for (const id of ['subscription-save', 'sheet-close']) document.querySelector<HTMLElement>(`[data-testid="${id}"]`)?.click();
  });
  await expect(page.getByTestId('up-next')).toContainText('Spotify');
  await expect(page).toHaveURL(/\/subscriptions$/);
});
