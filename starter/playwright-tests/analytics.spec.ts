import { test, expect } from '@playwright/test';

test.describe('Admin Analytics Smoke', () => {
  const requireAdminCredentials = () => {
    const email = process.env.ADMIN_USER_EMAIL;
    const password = process.env.ADMIN_USER_PASSWORD;

    if (!email || !password) {
      throw new Error('Missing ADMIN_USER_EMAIL or ADMIN_USER_PASSWORD in environment.');
    }

    return { email, password };
  };

  test.beforeEach(async ({ page }) => {
    const { email, password } = requireAdminCredentials();

    await page.goto('/login');

    if (!page.url().includes('/admin')) {
      await page.getByPlaceholder('admin@university.edu').fill(email);
      await page.locator('input[type="password"]').first().fill(password);
      await page.getByRole('button', { name: 'Sign In' }).click();

      const errorToast = page.getByRole('status').getByText(/Login failed|Access denied/i).first();
      await Promise.race([
        expect(page).toHaveURL('/admin', { timeout: 15000 }),
        expect(errorToast).toBeVisible({ timeout: 15000 }).then(async () => {
          const text = await errorToast.textContent();
          throw new Error(`Login failed with error: ${text || 'Unknown error'}`);
        }),
      ]);
    }

    await page.goto('/admin/analytics');
  });

  test('Admin analytics page loads and renders key sections', async ({ page }) => {
    test.setTimeout(90000);

    const heading = page.getByRole('heading', { name: 'Analytics' });
    await expect(heading).toBeVisible({ timeout: 20000 });

    const errorText = page.getByText(/No community found|Failed to load analytics data/i).first();
    await expect(errorText).not.toBeVisible({ timeout: 1000 });

    await expect(page.getByText('Total Members')).toBeVisible();
    await expect(page.getByText('Posts Today')).toBeVisible();
    await expect(page.getByText('Active Groups')).toBeVisible();
    await expect(page.getByText('Engagement Rate')).toBeVisible();

    await expect(page.getByRole('heading', { name: 'Posts by Type' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Member Joins by Day' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Recent Member Joins' })).toBeVisible();
  });
});
