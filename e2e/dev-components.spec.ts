import { expect, test } from './fixtures';

test.describe('Dev components gallery', () => {
  test('renders every shared component in light and dark without console errors', async ({ page }) => {
    await page.goto('/dev/components');
    await expect(page.getByTestId('dev-components-screen')).toBeVisible();
    await expect(page.getByText('Summary card · ring, legend, cut-out pill')).toBeVisible();

    await page.getByRole('tab', { name: 'Dark' }).click();
    await expect(page.getByRole('tab', { name: 'Dark' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'Light' }).click();
    await expect(page.getByRole('tab', { name: 'Light' })).toHaveAttribute('aria-selected', 'true');
  });
});
