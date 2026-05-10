import { test, expect } from '@playwright/test';

test.describe('Admin CRUD Operations', () => {
  const deleteRecentItem = async (page, recentItem) => {
    await recentItem.hover();
    const menuButton = recentItem.locator('button').first();
    await menuButton.click({ force: true });

    const deleteButton = recentItem.getByRole('button', { name: 'Delete' });
    await expect(deleteButton).toBeVisible({ timeout: 10000 });

    page.once('dialog', async (dialog) => {
      await dialog.accept();
    });
    await deleteButton.click({ force: true });
  };

  test.beforeEach(async ({ page }) => {
    if (!process.env.ADMIN_USER_EMAIL) {
      console.warn("ADMIN_USER_EMAIL is NOT defined in process.env!");
    } else {
      console.log(`ADMIN_USER_EMAIL is defined: ${process.env.ADMIN_USER_EMAIL.substring(0, 3)}...`);
    }

    await page.goto('/login');
    await page.getByPlaceholder('admin@university.edu').fill(process.env.ADMIN_USER_EMAIL || "");
    await page.getByPlaceholder('••••••••').fill(process.env.ADMIN_USER_PASSWORD || "");
    await page.getByRole('button', { name: 'Sign In' }).click();
    
    const errorToast = page.getByRole('status').getByText(/Login failed|Access denied/i).first();
    
    await Promise.race([
        expect(page).toHaveURL('/admin', { timeout: 15000 }),
        expect(errorToast).toBeVisible({ timeout: 15000 }).then(() => {
            return errorToast.textContent().then(text => {
                throw new Error(`Login failed with error: ${text}`);
            });
        })
    ]);

    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  });

  test('Create and delete a new post', async ({ page }) => {
    test.setTimeout(90000);
    const postTitle = `Test Post ${Math.random().toString(36).substring(7)}`;
    const postContent = 'This is a test post content created by Playwright.';

    await page.getByLabel(/Post Title/i).fill(postTitle);
    await page.getByLabel(/Content/i).fill(postContent);

    await page.getByRole('button', { name: 'Publish Post' }).click();

    await expect(page.getByRole('status').getByText(/created successfully!/i).first()).toBeVisible({ timeout: 45000 });

    const recentPost = page.locator('div.flex.items-start.gap-3').filter({ has: page.getByRole('heading', { level: 4, name: postTitle }) });
    await expect(recentPost).toBeVisible({ timeout: 15000 });

    await deleteRecentItem(page, recentPost);

    await expect(page.getByRole('status').getByText(/deleted successfully/i).first()).toBeVisible({ timeout: 45000 });
    await expect(recentPost).not.toBeVisible({ timeout: 15000 });
  });

  test('Create and delete a poll', async ({ page }) => {
    test.setTimeout(90000);
    const pollTitle = `Test Poll ${Math.random().toString(36).substring(7)}`;
    
    await page.getByRole('button', { name: 'Create Poll' }).click();
    await expect(page.getByText('Poll Mode')).toBeVisible();

    await page.getByLabel(/Poll Question|Post Title/i).fill(pollTitle);
    await page.locator('input[placeholder="Option 1"]').fill('Option A');
    await page.locator('input[placeholder="Option 2"]').fill('Option B');

    const recentPoll = page.locator('div.flex.items-start.gap-3').filter({ has: page.getByRole('heading', { level: 4, name: pollTitle }) });

    await page.getByRole('button', { name: 'Publish Poll' }).click();

    const pollErrorToast = page.getByRole('status').getByText(/Failed to create poll/i).first();
    await Promise.race([
      expect(recentPoll).toBeVisible({ timeout: 45000 }),
      expect(pollErrorToast).toBeVisible({ timeout: 45000 }).then(async () => {
        const errorText = await pollErrorToast.textContent();
        throw new Error(`Poll creation failed: ${errorText || 'Unknown error'}`);
      }),
    ]);

    await deleteRecentItem(page, recentPoll);

    await expect(page.getByRole('status').getByText(/deleted successfully/i).first()).toBeVisible({ timeout: 45000 });
    await expect(recentPoll).not.toBeVisible({ timeout: 15000 });
  });

});
