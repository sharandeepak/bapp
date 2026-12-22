import { readFile } from 'node:fs/promises';

import { expect, test } from './fixtures';

// SPEC.md F1 and section 8. A fresh browser context is a fresh database.
test.describe('Onboarding and Settings', () => {
  test('walks onboarding to Home, then uses every Settings row', async ({ page }) => {
    test.setTimeout(120_000);
    // Earlier stack screens stay mounted, so each step's pill is found inside its own screen.
    const next = (screen: string) => page.getByTestId(screen).getByTestId('onboarding-next').click();
    await page.goto('/');

    // Step 1: Welcome.
    await expect(page.getByTestId('onboarding-welcome-screen')).toBeVisible();
    await expect(page.getByText('1 of 7')).toBeVisible();
    await next('onboarding-welcome-screen');

    // Step 2: pre-filled wallets, locked Other, edit one, add one.
    await expect(page.getByTestId('onboarding-wallets-screen')).toBeVisible();
    await expect(page.getByTestId('wallet-tile-Food')).toContainText('₹1,000 a month');
    await expect(page.getByTestId('wallet-tile-Entertainment')).toContainText('₹500 a month');
    await expect(page.getByTestId('other-tile')).toContainText('Always on');

    await page.getByTestId('wallet-tile-Food').click();
    await page.getByTestId('wallet-amount-input').fill('1200');
    await page.getByTestId('wallet-save').click();
    await expect(page.getByTestId('wallet-tile-Food')).toContainText('₹1,200 a month');

    await page.getByTestId('add-wallet-tile').click();
    await page.getByTestId('wallet-name-input').fill('Entertainment');
    await page.getByTestId('wallet-amount-input').fill('800');
    await page.getByTestId('wallet-save').click();
    await expect(page.getByTestId('wallet-sheet-error')).toHaveText('You already have a wallet called Entertainment.');
    await page.getByTestId('wallet-name-input').fill('Travel');
    await page.getByTestId('tag-travel').click();
    await page.getByTestId('wallet-save').click();
    await expect(page.getByTestId('wallet-tile-Travel')).toContainText('₹800 a month');
    await next('onboarding-wallets-screen');

    // Step 3: UPI apps. GPay, PhonePe and Paytm start picked; add CRED.
    await expect(page.getByTestId('onboarding-upi-apps-screen')).toBeVisible();
    await expect(page.getByTestId('upi-app-gpay')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('upi-app-cred').click();
    await expect(page.getByTestId('upi-app-cred')).toHaveAttribute('aria-checked', 'true');
    await next('onboarding-upi-apps-screen');

    // Step 4: how bapp spots payments. Off Android, Continue goes straight to You're set.
    await expect(page.getByTestId('onboarding-how-it-works-screen')).toBeVisible();
    await expect(page.getByText('4 of 7')).toBeVisible();
    // SPEC.md D25: bapp does not read notifications, so onboarding never mentions them.
    await expect(page.getByTestId('onboarding-how-it-works-screen').getByText(/notification/i)).toHaveCount(0);
    await expect(page.getByTestId('privacy-card')).toContainText('Everything stays on this phone');
    await expect(page.getByTestId('onboarding-how-it-works-screen').getByTestId('onboarding-next')).toHaveText('Continue');
    await next('onboarding-how-it-works-screen');

    // You're set: every source says it needs the Android app, with no Fix.
    await expect(page.getByTestId('onboarding-done-screen')).toBeVisible();
    await expect(page.getByTestId('onboarding-done-screen').getByText('Done', { exact: true })).toBeVisible();
    const summary = page.getByTestId('setup-summary');
    await expect(summary.getByText('Android app only')).toHaveCount(3);
    await expect(summary.getByText('Notification access')).toHaveCount(0);
    await expect(summary.getByText('Fix')).toHaveCount(0);
    await expect(page.getByText('Missed a payment?')).toBeVisible();
    await next('onboarding-done-screen');

    // Finish lands on Home.
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(page.getByTestId('onboarding-welcome-screen')).toHaveCount(0);

    // Settings.
    await page.getByTestId('home-settings').click();
    await expect(page.getByTestId('settings-screen')).toBeVisible();
    await expect(page.getByTestId('settings-footer')).toContainText('Your transactions stay on this phone.');
    // The calendar backup, reminder health and Read bank SMS say so on web.
    await expect(page.getByText('Android app only')).toHaveCount(3);

    // Payment detection: every source needs the Android app on web.
    await page.getByTestId('payment-detection-row').click();
    await expect(page.getByTestId('payment-detection-screen')).toBeVisible();
    await expect(page.getByTestId('detection-notifications-row')).toHaveCount(0);
    await expect(page.getByTestId('detection-card-row')).toContainText('Android app only');
    await expect(page.getByTestId('detection-app-gpay')).toHaveCount(0);
    await expect(page.getByTestId('detection-warning')).toHaveCount(0);
    await page.getByTestId('payment-detection-screen').getByTestId('back-button').click();

    // Theme: the header button opens System, Light and Dark.
    await page.getByTestId('theme-button').click();
    await page.getByTestId('theme-dark').click();
    await expect(page.getByTestId('theme-button')).toHaveAccessibleName('Theme, Dark');

    // All wallets, from Home: archive Travel.
    await page.getByTestId('settings-back').click();
    await page.getByTestId('home-all-wallets').click();
    await expect(page.getByTestId('manage-wallets-screen')).toBeVisible();
    await expect(page.getByTestId('archived-row')).toContainText('None');
    await page.getByTestId('archive-Travel').click();
    await page.getByTestId('archive-confirm').click();
    await expect(page.getByText('Travel archived.')).toBeVisible();
    await expect(page.getByTestId('archive-Travel')).toHaveCount(0);
    await expect(page.getByTestId('archived-row')).toContainText('1');

    // Archived: restore Travel.
    await page.getByTestId('archived-row').click();
    await page.getByTestId('restore-Travel').click();
    await expect(page.getByText('Travel is back on Home.')).toBeVisible();
    await expect(page.getByTestId('archived-empty')).toBeVisible();
    await page.getByTestId('archived-wallets-screen').getByTestId('back-button').click();
    await page.getByTestId('manage-wallets-screen').getByTestId('back-button').click();
    await page.getByTestId('home-settings').click();

    // UPI apps: the onboarding pick was saved; make CRED the default.
    await page.getByTestId('upi-apps-row').click();
    await expect(page.getByTestId('upi-apps-settings-screen').getByTestId('upi-app-cred')).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('button', { name: 'Set CRED as default' }).click();
    await expect(page.getByTestId('upi-apps-settings-screen').getByTestId('upi-app-cred')).toHaveAccessibleName('CRED, default');
    await page.getByTestId('upi-apps-settings-screen').getByTestId('back-button').click();

    // Export: web downloads the JSON.
    const downloading = page.waitForEvent('download');
    await page.getByTestId('export-row').click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^bapp-export-\d{4}-\d{2}-\d{2}\.json$/);
    const file = JSON.parse(await readFile((await download.path())!, 'utf8'));
    expect(file.app).toBe('bapp');
    expect(file.tables.wallets.map((w: { name: string }) => w.name)).toEqual(['Food', 'Entertainment', 'Travel', 'Other']);
    expect(file.tables.settings.find((s: { key: string }) => s.key === 'preferredUpiApp').value).toBe('cred');
    await expect(page.getByText(/^Saved bapp-export-/)).toBeVisible();
    // Reset app is gone (design pass 1); export needs no merchant tables.
    expect(file.format).toBe(2);
    expect(Object.keys(file.tables)).not.toContain('merchant_memory');
    await expect(page.getByTestId('reset-row')).toHaveCount(0);
  });

  test('long-press and drag reorders UPI apps', async ({ page }) => {
    await page.goto('/onboarding/upi-apps');
    const rows = page.getByTestId('onboarding-upi-apps-screen').getByRole('checkbox');
    await expect(rows.first()).toHaveAccessibleName('GPay, default');

    // Hold BHIM (last of 5) for the long press, then drag it above GPay.
    const bhim = await page.getByTestId('upi-app-bhim').boundingBox();
    const gpay = await page.getByTestId('upi-app-gpay').boundingBox();
    await page.mouse.move(bhim!.x + 20, bhim!.y + bhim!.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(500);
    await page.mouse.move(bhim!.x + 20, gpay!.y + 4, { steps: 12 });
    await page.mouse.up();

    await expect(rows).toHaveText(['BHIM', 'GPay', 'PhonePe', 'Paytm', 'CRED'].map((name) => new RegExp(name)));
    // BHIM is not picked, so GPay stays the default.
    await expect(page.getByTestId('upi-app-gpay')).toHaveAccessibleName('GPay, default');
  });
});
