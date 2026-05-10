import { test, expect } from '@playwright/test';

test.describe('Admin Onboarding Flow Editor', () => {
  const requireAdminCredentials = () => {
    const email = process.env.ADMIN_USER_EMAIL;
    const password = process.env.ADMIN_USER_PASSWORD;

    if (!email || !password) {
      throw new Error('Missing ADMIN_USER_EMAIL or ADMIN_USER_PASSWORD in environment.');
    }

    return { email, password };
  };

  const saveFlow = async (page) => {
    const saveButton = page.getByRole('button', { name: /Save Flow/i });
    const successToast = page.getByRole('status').getByText(/Flow saved successfully/i).first();
    const errorToast = page.getByRole('status').getByText(/Failed to save flow/i).first();

    page.once('dialog', async (dialog) => {
      await dialog.accept();
    });

    await expect(saveButton).toBeEnabled({ timeout: 15000 }).catch(async () => {
      await page.keyboard.press('Tab');
      await expect(saveButton).toBeEnabled({ timeout: 15000 });
    });

    await saveButton.click();
    await Promise.race([
      expect(successToast).toBeVisible({ timeout: 45000 }),
      expect(errorToast).toBeVisible({ timeout: 45000 }).then(async () => {
        const text = await errorToast.textContent();
        throw new Error(`Flow save failed: ${text || 'Unknown error'}`);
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

    await page.goto('/admin/onboarding');
    await expect(page.getByRole('heading', { name: 'Onboarding Flow Builder' })).toBeVisible({
      timeout: 15000,
    });
  });

  test('Admin can edit root question text and save', async ({ page }) => {
    test.setTimeout(90000);

    const questionInput = page.getByPlaceholder('Enter your question...');

    await expect(questionInput).toBeVisible({ timeout: 15000 });

    const originalText = await questionInput.inputValue();
    const updatedText = `E2E root question ${Math.random().toString(36).slice(2, 8)}`;

    await questionInput.fill(updatedText);
    await expect(questionInput).not.toHaveValue(originalText);
    await saveFlow(page);

    await page.reload();
    await page.waitForTimeout(2000);
    await expect(page.getByRole('heading', { name: 'Onboarding Flow Builder' })).toBeVisible({
      timeout: 15000,
    });
    await expect(questionInput).toHaveValue(updatedText);

    // Restore original text for stability across test runs.
    await questionInput.fill(originalText || '');
    await expect(questionInput).not.toHaveValue(updatedText);
    await saveFlow(page);
  });

  test('Admin can edit an option label and save', async ({ page }) => {
    test.setTimeout(90000);

    const optionLabelInput = page.getByPlaceholder('Label shown to user').first();

    await expect(optionLabelInput).toBeVisible({ timeout: 15000 });

    const originalLabel = await optionLabelInput.inputValue();
    const updatedLabel = `E2E option ${Math.random().toString(36).slice(2, 8)}`;

    await optionLabelInput.fill(updatedLabel);
    await saveFlow(page);

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Onboarding Flow Builder' })).toBeVisible({
      timeout: 15000,
    });
    await expect(optionLabelInput).toHaveValue(updatedLabel);

    // Restore original label for stability across test runs.
    await optionLabelInput.fill(originalLabel || '');
    await saveFlow(page);
  });
});
