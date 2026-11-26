import { expect, test } from './fixtures';

test.describe('App start', () => {
  test('runs migrations and shows Home with data read from the database', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(page.getByText('This app holds no money.')).toBeVisible();
    // Proves the path screen -> hook -> service -> repository -> SQLite works.
    await expect(page.getByText('Theme: system')).toBeVisible();
    await expect(page.getByTestId('startup-error')).toHaveCount(0);
  });

  test('page is cross-origin isolated so web SQLite can run', async ({ page }) => {
    await page.goto('/');
    expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
  });
});
