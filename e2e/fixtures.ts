import { test as base, expect } from '@playwright/test';

/**
 * Every E2E test imports `test` from here. It fails the test on any uncaught page error
 * or console error, so a flow that "looks fine" but logs an error does not pass.
 */
export const test = base.extend<{ failOnErrors: void }>({
  failOnErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
      });
      await use();
      expect(errors, 'page logged errors').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
