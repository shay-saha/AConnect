import { test, expect } from '@playwright/test';

test.describe('Admin Profile Editor', () => {
  const requireAdminCredentials = () => {
    const email = process.env.ADMIN_USER_EMAIL;
    const password = process.env.ADMIN_USER_PASSWORD;

    if (!email || !password) {
      throw new Error('Missing ADMIN_USER_EMAIL or ADMIN_USER_PASSWORD in environment.');
    }
    
    return { email, password }
  };

  const saveProfile = async (page) => {
    const saveButton = page.getByRole('button', { name: /Save Changes/i });
    const successToast = page.getByRole('status').getByText(/Profile updated successfully!/i).first();
    const errorToast = page.getByRole('status').getByText(/Failed to save profile/i).first();

    await saveButton.click();
    await Promise.race([
        expect(successToast).toBeVisible({ timeout: 45000 }),
        expect(errorToast).toBeVisible({ timeout: 45000 }).then(async () =>{
            const text = await errorToast.textContent();
            throw new Error(`Profile save failed: ${text || 'unknown error'}`);
        }),
    ]);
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

    await page.goto('/admin/profile');
    await expect(page.getByRole('heading', { name: 'My Profile'})).toBeVisible({
        timeout: 15000,
    });
  });

  test('Admin can edit profile name and biography and save', async ({ page }) => {
    test.setTimeout(90000);

    const nameInput = page.getByPlaceholder('Your display name');
    await expect(nameInput).toBeVisible({ timeout: 15000 });
    const originalName = await nameInput.inputValue();
    const updatedName = `E2E display name ${Math.random().toString(36).slice(2, 8)}`;
    await nameInput.fill(updatedName);

    const bioInput = page.getByPlaceholder('Tell us about yourself...');
    await expect(bioInput).toBeVisible({ timeout: 15000 });
    const originalBio = await bioInput.inputValue();
    const updatedBio = `E2E biography ${Math.random().toString(36).slice(2, 8)}`;
    await bioInput.fill(updatedBio);

    await saveProfile(page);
    await page.reload();

    await expect(page.getByRole('heading', { name: 'My Profile'})).toBeVisible({
        timeout: 15000,
    });

    await expect(nameInput).toHaveValue(updatedName);
    await expect(bioInput).toHaveValue(updatedBio);

    // Restore original text for stability across test runs.
    await nameInput.fill(originalName || '');
    await bioInput.fill(originalBio || '');
    await saveProfile(page);
  })

}) 