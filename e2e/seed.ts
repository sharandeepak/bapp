import { expect, type Page } from '@playwright/test';

/**
 * Finishes onboarding through the dev-only /dev/seed route with the design's sample wallets
 * (Food ₹1,000, Entertainment ₹500, Groceries ₹3,000, Travel ₹800) and waits for Home.
 */
export async function seedApp(page: Page): Promise<void> {
  await page.goto('/dev/seed');
  await expect(page.getByTestId('home-screen')).toBeVisible();
}
