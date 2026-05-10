import { test, expect } from '@playwright/test';

test.describe('Admin Posts Editor', () => {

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

    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  });

  test('Create post and view in post list then delete', async ({ page }) => {
    test.setTimeout(90000);
    const postTitle = `Test Post ${Math.random().toString(36).substring(7)}`;
    const postContent = 'This is a test post content created by Playwright.';

    await page.getByLabel(/Post Title/i).fill(postTitle);
    await page.getByLabel(/Content/i).fill(postContent);

    await page.getByRole('button', { name: 'Publish Post' }).click();

    await expect(page.getByRole('status').getByText(/created successfully!/i).first()).toBeVisible({ timeout: 45000 });
    await page.goto('/admin/posts');
    await expect(page.getByRole('heading', { name: 'All Posts'})).toBeVisible();

    await page.getByPlaceholder('Search posts...').fill(postTitle);
    await expect(page.getByText('1 post found')).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('heading', { name: postTitle })).toBeVisible({ timeout: 15000 });

    const postCard = page.locator('div').filter({
      has: page.getByRole('heading', { name: postTitle }),
    }).first();

    page.once('dialog', async (dialog) => {
      await dialog.accept();
    });

    await postCard.hover();
    await postCard.getByTitle('Delete Post').click({ force: true });

    await expect(page.getByRole('status').getByText(/Post deleted successfully/i).first()).toBeVisible({
      timeout: 45000,
    });
    await expect(page.getByRole('heading', { name: postTitle })).not.toBeVisible({ timeout: 15000 });
  });

})  
