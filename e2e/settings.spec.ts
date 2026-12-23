import { readFile } from 'node:fs/promises';

import { expect, test } from './fixtures';
import { seedApp } from './seed';

// SPEC.md section 8, Settings.
test.describe('Settings', () => {
  test('uses every Settings row', async ({ page }) => {
    test.setTimeout(120_000);
    await seedApp(page);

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

    // UPI apps: pick CRED and make it the default.
    await page.getByTestId('upi-apps-row').click();
    await page.getByTestId('upi-apps-settings-screen').getByTestId('upi-app-cred').click();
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
    expect(file.tables.wallets.map((w: { name: string }) => w.name)).toEqual(['Food', 'Entertainment', 'Groceries', 'Travel', 'Other']);
    expect(file.tables.settings.find((s: { key: string }) => s.key === 'preferredUpiApp').value).toBe('cred');
    await expect(page.getByText(/^Saved bapp-export-/)).toBeVisible();
    // Reset app is gone (design pass 1); export needs no merchant tables.
    expect(file.format).toBe(2);
    expect(Object.keys(file.tables)).not.toContain('merchant_memory');
    await expect(page.getByTestId('reset-row')).toHaveCount(0);
  });

  test('long-press and drag reorders UPI apps', async ({ page }) => {
    await seedApp(page);
    await page.getByTestId('home-settings').click();
    await page.getByTestId('upi-apps-row').click();
    const rows = page.getByTestId('upi-apps-settings-screen').getByRole('checkbox');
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
