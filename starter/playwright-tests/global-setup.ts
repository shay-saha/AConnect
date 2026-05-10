import { chromium, type FullConfig } from '@playwright/test';
import fs from 'fs/promises';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config();

const resolveStorageStatePath = (config: FullConfig) => {
  const candidate = config.projects[0]?.use?.storageState;

  if (typeof candidate === 'string' && candidate.length > 0) {
    return path.isAbsolute(candidate) ? candidate : path.join(config.rootDir, candidate);
  }

  return path.join(config.rootDir, 'playwright', '.auth', 'admin.json');
};

export default async function globalSetup(config: FullConfig) {
  const storageStatePath = resolveStorageStatePath(config);
  const baseURL =
    config.projects[0]?.use?.baseURL?.toString() || 'http://localhost:3000';

  const email = process.env.ADMIN_USER_EMAIL;
  const password = process.env.ADMIN_USER_PASSWORD;

  if (!email || !password) {
    throw new Error('Missing ADMIN_USER_EMAIL or ADMIN_USER_PASSWORD in environment.');
  }

  await fs.mkdir(path.dirname(storageStatePath), { recursive: true });

  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();

  await page.goto(`${baseURL}/login`);

  await page.getByPlaceholder('admin@university.edu').fill(email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.getByRole('button', { name: 'Sign In' }).click();

  const errorToast = page
    .getByRole('status')
    .filter({ hasText: /login failed|access denied|invalid|unauthorized|incorrect/i })
    .first();

  try {
    await page.waitForURL('**/admin', { timeout: 90000 });
  } catch (error) {
    const hasErrorToast = await errorToast
      .isVisible({ timeout: 1000 })
      .catch(() => false);

    if (hasErrorToast) {
      const text = await errorToast.textContent();
      throw new Error(`Login failed with error: ${text || 'Unknown error'}`);
    }

    const statusTexts = await page.getByRole('status').allTextContents().catch(() => []);
    const currentUrl = page.url();
    const summary = statusTexts
      .map((value) => value?.trim())
      .filter(Boolean)
      .join(' | ');

    throw new Error(
      `Login did not reach /admin within 45s. Current URL: ${currentUrl}. Status: ${summary || 'none'}`
    );
  }

  await context.storageState({ path: storageStatePath });
  await browser.close();
}
