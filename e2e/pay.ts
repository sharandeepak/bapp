import type { Page } from '@playwright/test';

/** Types an amount on the Pay screen's own keypad. */
export async function typeAmount(page: Page, amount: string): Promise<void> {
  for (const key of amount) await page.getByTestId(`key-${key}`).click();
}
