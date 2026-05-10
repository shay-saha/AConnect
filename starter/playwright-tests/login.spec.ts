import { test, expect } from '@playwright/test';

test.describe('Admin Login Flow - login then logout', () => {
  const requireAdminCredentials = () => {
    const email = process.env.ADMIN_USER_EMAIL;
    const password = process.env.ADMIN_USER_PASSWORD;

    if (!email || !password) {
      throw new Error('Missing ADMIN_USER_EMAIL or ADMIN_USER_PASSWORD in environment.');
    }

    return { email, password };
  };

  const logoutFromAdmin = async (page) => {
    const logoutButton = page.getByRole('button', { name: /Log out|Logging out/i });
    await expect(logoutButton).toBeVisible({ timeout: 15000 });
    await logoutButton.click();

    await expect(page).toHaveURL('/login', { timeout: 15000 });
    await expect(page.getByRole('button', { name: /sign in/i })).toBeVisible();
  };

  test('Admin can login then logout successfully', async ({ page }) => {
    test.setTimeout(60000);
    const { email, password } = requireAdminCredentials();

    if (!process.env.ADMIN_USER_EMAIL) {
      console.warn('ADMIN_USER_EMAIL is NOT defined in process.env!');
    } else {
      console.log(`ADMIN_USER_EMAIL is defined: ${process.env.ADMIN_USER_EMAIL.substring(0, 3)}...`);
    }

    await page.goto('/login');

    if (page.url().includes('/admin')) {
      await logoutFromAdmin(page);
      await page.goto('/login');
    }

    await page.getByPlaceholder('admin@university.edu').fill(email);
    await page.locator('input[type="password"]').first().fill(password);
    await page.getByRole('button', { name: 'Sign In' }).click();

    const loginErrorToast = page.getByRole('status').getByText(/Login failed|Access denied/i).first();

    await Promise.race([
      expect(page).toHaveURL('/admin', { timeout: 15000 }),
      expect(loginErrorToast).toBeVisible({ timeout: 15000 }).then(async () => {
        const text = await loginErrorToast.textContent();
        throw new Error(`Login failed with error: ${text || 'Unknown error'}`);
      }),
    ]);

    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await logoutFromAdmin(page);
  });
});
