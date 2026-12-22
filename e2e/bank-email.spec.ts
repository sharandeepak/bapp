import { readFile } from 'node:fs/promises';

import { expect, test } from './fixtures';
import { typeAmount } from './pay';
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
    await typeAmount(page, '200');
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

  // SPEC.md section 5, beta banks: Swiggy is a Food brand, but a beta bank's email never places it.
  test('a beta bank email to a known brand waits in To review', async ({ page }) => {
    await seedApp(page);
    await page.getByTestId('notif-simulator-open').click();
    await page.getByTestId('email-simulate-beta').click();
    await expect(page.getByTestId('email-simulator-status')).toHaveText('Bank email in the fake mailbox. Tap Refresh.');
    await page.getByTestId('notif-simulator-close').click();

    await page.getByTestId('nav-review').click();
    await expect(page.getByTestId('review-empty')).toBeVisible();
    await page.getByTestId('review-refresh').click();
    const card = page.getByTestId(/^review-card-e-web-/);
    await expect(card).toContainText('Canara Bank · XX8765');
    await expect(card).toContainText('swiggy@okaxis');
    await expect(card).toContainText('₹95');
  });

  // SPEC.md section 5, tracked accounts: the first sync lists the account; you pick it once.
  test('the first sync asks to pick accounts, and Payment detection shows the pick', async ({ page }) => {
    await seedApp(page);
    await page.getByTestId('notif-simulator-open').click();
    await page.getByTestId('email-simulate').click();
    await page.getByTestId('notif-simulator-close').click();
    await page.getByTestId('home-refresh').click();

    await page.getByTestId('pick-accounts-open').click();
    await expect(page.getByTestId('pick-accounts-screen')).toContainText('HDFC Bank XX4321');
    await page.getByTestId('pick-accounts-save').click();
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(page.getByTestId('pick-accounts-prompt')).toHaveCount(0);

    await page.getByTestId('home-settings').click();
    await page.getByTestId('payment-detection-row').click();
    await expect(page.getByTestId('tracked-account-hdfc-4321')).toContainText('Tracked: its debits count');
    await expect(page.getByTestId('tracked-accounts-pick-row')).toHaveCount(0);
  });

  // SPEC.md section 5, new account found (stories 18, 19 and 21): web posts no notification, so the
  // question waits in Settings. The held debit shows nowhere until Track places it.
  test('a bank email from a new account waits for Track in Settings, then lands in To review', async ({ page }) => {
    await seedApp(page);
    await page.getByTestId('notif-simulator-open').click();
    await page.getByTestId('email-simulate').click();
    await page.getByTestId('notif-simulator-close').click();
    await page.getByTestId('home-refresh').click();
    await page.getByTestId('pick-accounts-open').click();
    await page.getByTestId('pick-accounts-save').click();
    await expect(page.getByTestId('home-screen')).toBeVisible();

    await page.getByTestId('notif-simulator-open').click();
    await page.getByTestId('email-simulate-new-account').click();
    await expect(page.getByTestId('email-simulator-status')).toHaveText('Bank email in the fake mailbox. Tap Refresh.');
    await page.getByTestId('notif-simulator-close').click();
    await page.getByTestId('home-refresh').click();

    await page.getByTestId('home-settings').click();
    const question = page.getByTestId('account-question-hdfc-5678');
    await expect(question).toContainText('HDFC Bank XX5678');
    await page.getByTestId('settings-back').click();
    await page.getByTestId('nav-review').click();
    await page.getByTestId('review-refresh').click();
    await expect(page.getByTestId(/^review-card-/).filter({ hasText: 'XX5678' })).toHaveCount(0);

    await page.getByTestId('nav-home').click();
    await page.getByTestId('home-settings').click();
    await page.getByTestId('question-track-hdfc-5678').click();
    await expect(page.getByTestId('account-questions')).toHaveCount(0);
    await page.getByTestId('settings-back').click();
    await page.getByTestId('nav-review').click();
    await expect(page.getByTestId(/^review-card-/).filter({ hasText: 'XX5678' })).toContainText('₹85');
  });

  // Stories 58 and 59: an alert the parser cannot read is counted, and Share sample downloads it
  // with every digit masked, only when tapped.
  test('an unreadable bank email is counted and its sample shared with digits masked', async ({ page }) => {
    await seedApp(page);
    await page.getByTestId('notif-simulator-open').click();
    await page.getByTestId('email-simulate-unreadable').click();
    await expect(page.getByTestId('email-simulator-status')).toHaveText('Unreadable bank email in the fake mailbox. Tap Refresh, then open Payment detection.');
    await page.getByTestId('notif-simulator-close').click();
    await page.getByTestId('home-refresh').click();

    await page.getByTestId('home-settings').click();
    await page.getByTestId('payment-detection-row').click();
    await expect(page.getByTestId('unreadable-emails-row')).toContainText("1 bank email couldn't be read");

    const downloading = page.waitForEvent('download');
    await page.getByTestId('unreadable-share-row').click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^bapp-bank-email-sample-\d{4}-\d{2}-\d{2}\.txt$/);
    const text = await readFile((await download.path())!, 'utf8');
    expect(text).toContain("HDFC Bank: 1 couldn't be read");
    expect(text).toContain('Your account #### has been debited for a UPI txn on ##-##-##.');
    // Only the count carries a digit: nothing from the email does.
    expect(text.replace("1 couldn't be read", '')).not.toMatch(/\d/);
  });
  // Ticket 19: an alert from a bank bapp cannot read is counted from its sender, and Share sample
  // downloads it with every digit masked, only when tapped.
  test('an alert from an unsupported bank shows "Not supported yet" and shares a masked sample', async ({ page }) => {
    await seedApp(page);
    await page.getByTestId('notif-simulator-open').click();
    await page.getByTestId('email-simulate-unsupported').click();
    await expect(page.getByTestId('email-simulator-status')).toHaveText('UCO Bank alert in the fake mailbox. Tap Refresh, then open Payment detection.');
    await page.getByTestId('notif-simulator-close').click();
    await page.getByTestId('home-refresh').click();

    await page.getByTestId('home-settings').click();
    await page.getByTestId('payment-detection-row').click();
    await expect(page.getByTestId('unsupported-bank-uco')).toContainText('Found alerts from UCO Bank. Not supported yet');

    const downloading = page.waitForEvent('download');
    await page.getByTestId('unsupported-share-uco').click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^bapp-unsupported-bank-sample-\d{4}-\d{2}-\d{2}\.txt$/);
    const text = await readFile((await download.path())!, 'utf8');
    expect(text).toContain('UCO Bank: 1 alert, not supported yet');
    expect(text).toContain('Your A/c XX#### is debited for Rs.###.## on ##-##-##');
    // Only the count carries a digit: nothing from the email does.
    expect(text.replace('1 alert', '')).not.toMatch(/\d/);
  });

  // SPEC.md section 5, connected mailboxes: Remove asks once, then revokes; Connect Gmail shows while
  // none is listed. On web the fake mailbox stands in for Google's consent screen.
  test('Remove asks once and revokes, then Connect Gmail connects a mailbox', async ({ page }) => {
    await seedApp(page);
    await page.getByTestId('home-settings').click();
    await page.getByTestId('payment-detection-row').click();
    await expect(page.getByTestId('detection-mailbox-web')).toContainText('you@example.com');

    await page.getByTestId('detection-mailbox-web-remove').click();
    await expect(page.getByTestId('detection-mailbox-web')).toContainText('Entries already made stay.');
    await page.getByTestId('detection-mailbox-web-cancel').click();
    await expect(page.getByTestId('detection-mailbox-web-remove')).toBeVisible();

    await page.getByTestId('detection-mailbox-web-remove').click();
    await page.getByTestId('detection-mailbox-web-confirm-remove').click();
    await expect(page.getByTestId('detection-mailbox-web')).toHaveCount(0);
    await expect(page.getByTestId('detection-mail-connect')).toContainText('Connect Gmail');
    await expect(page.getByTestId('detection-mail-connect')).toContainText('Supported: HDFC Bank. In beta: SBI, Bank of Baroda, Union Bank, PNB, Canara Bank');

    await page.getByTestId('detection-mail-connect').click();
    await expect(page.getByTestId('detection-mailbox-mb2')).toContainText('mailbox2@example.com');
    await expect(page.getByTestId('detection-mail-connect')).toContainText('Add Gmail account');
  });

  // Ticket 14: up to two mailboxes. "Add Gmail account" connects a second fake mailbox, then no
  // third can be added. The simulated alert lands in both mailboxes, and Refresh makes one entry.
  test('a second mailbox: no third can be added, and one payment in both makes one entry', async ({ page }) => {
    await seedApp(page);
    await page.getByTestId('home-settings').click();
    await page.getByTestId('payment-detection-row').click();
    await expect(page.getByTestId('detection-mail-connect')).toContainText('Add Gmail account');
    await page.getByTestId('detection-mail-connect').click();
    await expect(page.getByTestId('detection-mailbox-mb2')).toContainText('mailbox2@example.com');
    await expect(page.getByTestId('detection-mailbox-web')).toContainText('you@example.com');
    await expect(page.getByTestId('detection-mail-connect')).toHaveCount(0);

    // In-app navigation: a reload would start the fake mailboxes again with one.
    await page.goBack();
    await page.getByTestId('settings-back').click();
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await page.getByRole('button', { name: 'Scan and pay' }).click();
    await page.getByTestId('scan-link-input').fill(LINK);
    await page.getByTestId('scan-link-submit').click();
    await typeAmount(page, '200');
    await page.getByRole('button', { name: 'Pay ₹200 with GPay' }).click();
    await page.getByTestId('pay-done').click();
    await expect(page.getByTestId('home-screen')).toBeVisible();

    await page.getByTestId('notif-simulator-open').click();
    await page.getByTestId('email-simulate').click();
    await expect(page.getByTestId('email-simulator-status')).toHaveText('Bank email in the fake mailbox. Tap Refresh.');
    await page.getByTestId('notif-simulator-close').click();
    await page.getByTestId('home-refresh').click();
    await expect(page.getByTestId('payment-toast')).toHaveText('₹200 paid from Food. ₹800 left.');

    // A second Refresh finds nothing new: the copy from the other mailbox never made a second entry.
    await page.getByTestId('nav-review').click();
    await page.getByTestId('review-refresh').click();
    await expect(page.getByTestId('review-empty')).toBeVisible();
  });
});
