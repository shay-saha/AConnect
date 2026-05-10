import { test, expect } from '@playwright/test';

test.describe('Admin Settings Save', () => {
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

    await page.goto('/admin/settings');
    await expect(page.getByRole('heading', { name: 'Bot Settings' })).toBeVisible({ timeout: 15000 });
  });

  test('Admin can save settings and see persisted values', async ({ page }) => {
    test.setTimeout(90000);

    const instructionsInput = page.getByPlaceholder(
      'e.g., Do not mention pricing. Always recommend contacting support for complex questions.'
    );
    const blockedInput = page.getByPlaceholder('spam, inappropriate, competitor-name');
    const saveButton = page.getByRole('button', { name: /Save Settings/i });

    await expect(instructionsInput).toBeVisible({ timeout: 15000 });
    await expect(blockedInput).toBeVisible({ timeout: 15000 });

    const originalInstructions = await instructionsInput.inputValue();
    const originalBlocked = await blockedInput.inputValue();

    const uniqueSuffix = Math.random().toString(36).slice(2, 8);
    const updatedInstructions = `E2E instructions ${uniqueSuffix}`;
    const updatedBlocked = `e2e_blocked_${uniqueSuffix}, test_keyword`;

    await instructionsInput.fill(updatedInstructions);
    await blockedInput.fill(updatedBlocked);

    await saveButton.click();
    await expect(
      page.getByRole('status').getByText(/Settings saved successfully/i).first()
    ).toBeVisible({ timeout: 45000 });

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Bot Settings' })).toBeVisible({ timeout: 15000 });
    await expect(instructionsInput).toHaveValue(updatedInstructions);
    await expect(blockedInput).toHaveValue(updatedBlocked);

    // Restore original values to keep the environment stable for other tests.
    await instructionsInput.fill(originalInstructions || '');
    await blockedInput.fill(originalBlocked || '');
    await saveButton.click();
    await expect(
      page.getByRole('status').getByText(/Settings saved successfully/i).first()
    ).toBeVisible({ timeout: 45000 });
  });

  test('Admin can switch provider and save', async ({ page }) => {
    test.setTimeout(90000);

    const providerSelect = page.locator('select').first();
    const saveButton = page.getByRole('button', { name: /Save Settings/i });
    const successToast = page.getByRole('status').getByText(/Settings saved successfully/i).first();
    const apiKeyWarning = page.getByRole('status').getByText(/API Key is required/i).first();

    await expect(providerSelect).toBeVisible({ timeout: 15000 });

    const originalProvider = await providerSelect.inputValue();
    const nextProvider = originalProvider === 'deepseek' ? 'openai' : 'deepseek';

    await providerSelect.selectOption(nextProvider);
    await saveButton.click();

    const outcome = await Promise.race([
      successToast.waitFor({ timeout: 45000 }).then(() => 'success'),
      apiKeyWarning.waitFor({ timeout: 15000 }).then(() => 'api-key-warning'),
    ]);

    if (outcome === 'api-key-warning') {
      throw new Error('Settings save blocked: bot is enabled but no API key is set. Disable the bot or set a key to run this test.');
    }

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Bot Settings' })).toBeVisible({ timeout: 15000 });
    await expect(providerSelect).toHaveValue(nextProvider);

    // Restore original provider to keep the environment stable for other tests.
    await providerSelect.selectOption(originalProvider);
    await saveButton.click();

    const restoreOutcome = await Promise.race([
      successToast.waitFor({ timeout: 45000 }).then(() => 'success'),
      apiKeyWarning.waitFor({ timeout: 15000 }).then(() => 'api-key-warning'),
    ]);

    if (restoreOutcome === 'api-key-warning') {
      throw new Error('Restore blocked: bot is enabled but no API key is set. Disable the bot or set a key to run this test.');
    }
  });
});
