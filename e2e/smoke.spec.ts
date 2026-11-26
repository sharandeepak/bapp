import { expect, test } from './fixtures';

test.describe('App start', () => {
  test('runs migrations and lands a fresh database on onboarding welcome', async ({ page }) => {
    await page.goto('/');

    // The root layout reads `onboardedAt` through hook, service, repository and SQLite.
    // A fresh database has none, so the app redirects to onboarding.
    await expect(page.getByTestId('onboarding-welcome-screen')).toBeVisible();
    await expect(page).toHaveURL(/\/onboarding\/welcome$/);
    await expect(page.getByTestId('startup-error')).toHaveCount(0);
  });

  test('page is cross-origin isolated so web SQLite can run', async ({ page }) => {
    await page.goto('/');
    expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
  });
});
