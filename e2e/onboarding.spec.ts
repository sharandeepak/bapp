import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';

// SPEC.md F1. A fresh browser context is a fresh database. A development build on web reads a made-up
// month of bank SMS and email (src/repositories/sms-inbox/samples.ts).
const next = async (page: Page) => {
  // A new step ignores its button for 350 ms, so a double tap cannot press two steps.
  await page.waitForTimeout(400);
  await page.getByTestId('onboarding-next').click();
};

/** ₹1,200 out, one ₹100 at a time from the keyboard, which takes the screen reader's path. */
async function squeezeFood(page: Page) {
  const food = page.getByTestId('bubble-food');
  await expect(food).toBeVisible();
  for (let i = 0; i < 12; i += 1) await food.press('Enter');
  await expect(page.getByTestId('squeeze-free')).toHaveAccessibleName('₹1,200');
}

test.describe('Onboarding', () => {
  test('the real number: reads the month, moves a shop, squeezes and lands on Home with a goal', async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto('/');
    await expect(page.getByTestId('guess-amount')).toHaveAccessibleName('₹15,000');
    await next(page);

    // What bapp reads comes before the system asks. "Not now" stays here.
    await page.getByTestId('source-sms').click();
    await expect(page.getByTestId('source-sheet')).toContainText('Never keeps the message itself');
    await page.getByTestId('source-not-now').click();
    await expect(page.getByTestId('source-agree')).not.toBeInViewport();
    await page.getByTestId('source-sms').click();
    await page.getByTestId('source-agree').click();

    await expect(page.getByTestId('real-total')).toHaveAccessibleName('₹13,657');
    await expect(page.getByTestId('real-line')).toHaveText('You guessed ₹1,343 too high.');

    // "Everything else" holds a person: not spending, then brought back.
    // The web dialog of the last sheet keeps the focus for its 0.4 s way out.
    await expect(async () => {
      await page.getByTestId('bubble-REST').press('Enter');
      await expect(page.getByTestId('shop-rahul sharma')).toBeVisible({ timeout: 500 });
    }).toPass();
    await page.getByTestId('shop-rahul sharma').click();
    await page.getByTestId('move-not-spending').click();
    await page.getByTestId('shop-done').click();
    await expect(page.getByTestId('real-total')).not.toHaveAccessibleName('₹13,657');
    await page.getByTestId('real-bring-back').click();
    await expect(page.getByTestId('real-total')).toHaveAccessibleName('₹13,657');
    await next(page);

    await expect(page.getByTestId('year-total')).toHaveAccessibleName('₹36,120');
    await next(page);
    await page.getByTestId('goal-goa').click();
    await expect(page.getByTestId('goal-goa')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('goal-price-up').click();
    await expect(page.getByTestId('goal-price')).not.toHaveAccessibleName('₹20,000');
    await page.getByTestId('goal-price-down').click();
    await expect(page.getByTestId('goal-price')).toHaveAccessibleName('₹20,000');
    await next(page);

    await squeezeFood(page);
    await expect(page.getByTestId('onboarding-next')).toHaveText('Free ₹1,200 every month');
    await next(page);
    await page.getByTestId('time-begin').click();
    await expect(page.getByTestId('time-line')).toHaveText('17 months, ₹1,200 at a time');

    await expect(page.getByTestId('onboarding-done-screen')).toBeVisible();
    await expect(page.getByTestId('done-line')).toHaveText('₹1,200 a month now belongs to Goa.');
    await next(page);
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(page.getByTestId('wallet-tile-Groceries')).toBeVisible();

    // The goal is in Settings: change it, then remove it.
    await page.getByTestId('home-settings').click();
    const row = page.getByTestId('savings-goal-row');
    await expect(row).toContainText('Goa: ₹1,200 a month');
    await row.click();
    await page.getByTestId('goal-monthly').fill('');
    await page.getByTestId('goal-save').click();
    await expect(page.getByTestId('goal-error')).toHaveText('Enter how much you set free each month.');
    await page.getByTestId('goal-monthly').fill('2000');
    await page.getByTestId('goal-save').click();
    await expect(row).toContainText('Goa: ₹2,000 a month');
    await row.click();
    await page.getByTestId('goal-remove').click();
    await expect(row).toContainText('None yet');
  });

  test('the guess: picks where most of it goes, keeps everything, and goes back', async ({ page }) => {
    await page.goto('/');
    // The second tap of a double tap lands on "Go with my guess" and must not press it.
    await page.getByTestId('onboarding-next').dblclick();
    await expect(page.getByTestId('onboarding-source-screen')).toBeVisible();
    await page.waitForTimeout(400);
    await page.getByTestId('source-guess').click();
    await expect(page.getByTestId('split-total')).toHaveAccessibleName('₹15,000');
    await page.getByTestId('bubble-food').press('Enter');
    await next(page);
    await expect(page.getByTestId('year-sum')).toContainText('× 12 months');
    await page.getByTestId('onboarding-back').click();
    await expect(page.getByTestId('onboarding-split-screen')).toBeVisible();
    await next(page);
    await next(page);
    await next(page);

    // A finger holds a bubble and money keeps coming out. "Put it all back" returns it.
    const free = page.getByTestId('squeeze-free');
    await expect(free).toHaveAccessibleName('₹0');
    const food = page.getByTestId('bubble-food');
    await expect(async () => {
      const before = await food.boundingBox();
      await page.waitForTimeout(200);
      expect(await food.boundingBox()).toEqual(before);
    }).toPass();
    const box = (await food.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(free).toHaveAccessibleName(/^₹[1-9],\d00$/);
    await page.mouse.up();
    await page.getByTestId('squeeze-put-back').click();

    // Nothing squeezed: no months to live through, and no goal.
    await expect(free).toHaveAccessibleName('₹0');
    await expect(page.getByTestId('squeeze-when')).toHaveText('Goa is waiting');
    await next(page);
    await expect(page.getByTestId('done-line')).toHaveText('Your wallets are ready. Squeeze them whenever you like.');
    await next(page);
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await page.getByTestId('home-settings').click();
    await expect(page.getByTestId('savings-goal-row')).toContainText('None yet');
  });

  test('Skip gives two wallets', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('onboarding-skip').click();
    await expect(page.getByTestId('onboarding-done-screen')).toBeVisible();
    await expect(page.getByTestId('bubble-Food')).toContainText('₹1,000');
    await expect(page.getByTestId('bubble-Entertainment')).toContainText('₹500');
    await next(page);
    await expect(page.getByTestId('summary-card')).toContainText('₹1,500');
  });
});
