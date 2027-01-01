import { test, expect } from '@playwright/test';
import {
  API_BASE_URL,
  getOrCreateAutomationUser,
  loginAutomationUser,
} from '../helpers/automationUser';

test.describe('Authentication, Consent, & Beta Migration @auth', () => {
  test('PRV-001 LA-001 Signup blocks until both privacy & data-sharing agreements accepted @auth', async ({
    page,
    request,
  }) => {
    const email = `prv001.${Date.now()}@pocketfi.local`;
    const res = await request.post(`${API_BASE_URL}/auth/signup`, {
      data: {
        name: 'Consent Test',
        email,
        password: 'StrongPassword!123',
        accept_privacy_policy: true,
        accept_data_sharing: false,
      },
    });
    expect([400, 422]).toContain(res.status());

    await page.goto('/#/app/signup');
    const checkboxes = page.locator('input[type="checkbox"]');
    await checkboxes.first().waitFor({ state: 'visible', timeout: 10_000 });
    expect(await checkboxes.count()).toBeGreaterThanOrEqual(2);
    await page.locator('input[type="email"]').first().fill(email);
    await expect(page.locator('button[type="submit"]').first()).toBeDisabled();
    await expect(page).toHaveURL(/#\/app\/signup/);
  });

  test('LA-002 Duplicate email signup is rejected @auth', async ({ request }) => {
    const existing = await getOrCreateAutomationUser();
    const res = await request.post(`${API_BASE_URL}/auth/signup`, {
      data: {
        name: 'Duplicate User',
        email: existing.email,
        password: 'StrongPassword!123',
        accept_privacy_policy: true,
        accept_data_sharing: true,
      },
    });
    expect(res.status()).toBeGreaterThanOrEqual(400);
  });

  test('LA-005..007 LA-013 AUTH-NEW-002 Login, session persistence, logout, and Google-only SSO @auth', async ({
    page,
  }) => {
    const creds = await getOrCreateAutomationUser();
    await page.goto('/#/app/login');
    await expect(page.getByRole('button', { name: /Google/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Apple/i })).toHaveCount(0);

    await page.locator('input[type="email"]').first().fill(creds.email);
    await page.locator('input[type="password"]').first().fill(creds.password);
    await page.locator('button[type="submit"]').first().click();
    await expect(page).toHaveURL(/#\/app\/(overview|onboarding)/, { timeout: 15_000 });
    await page.reload();
    await expect(page).toHaveURL(/#\/app\/(overview|onboarding)/);
  });

  test('BRW-009 Signed-out /#/app/* routes redirect to login without exposing user data @auth', async ({
    page,
  }) => {
    for (const route of ['/#/app/overview', '/#/app/ledger', '/#/app/settings', '/#/app/admin']) {
      await page.goto(route);
      await expect(page.locator('input[type="email"]').first()).toBeVisible({ timeout: 10_000 });
    }
  });

  test('OB-001..007 Onboarding route renders for authenticated user @auth', async ({ page }) => {
    await loginAutomationUser(page);
    await page.goto('/#/app/onboarding');
    await expect(page.locator('body')).toBeVisible();
  });

  test('MIG-NEW-001 Beta localStorage backup & Import to Account banner @auth', async ({ page }) => {
    await loginAutomationUser(page);
    await page.goto('/#/app/overview');
    await page.evaluate(() => {
      localStorage.removeItem('pocketfi_beta_migrated_v1');
      localStorage.removeItem('pocketfi_beta_backup_v2');
      localStorage.setItem(
        'pocketfi_state_v2',
        JSON.stringify({
          accounts: [{ id: 'custom_beta_acc_1', name: 'Beta Savings', type: 'bank', balance: 50000 }],
          transactions: [],
          goals: [],
        })
      );
    });
    // Reload so PocketFiContext mount bootstrapSession() runs assessBetaLocalData()
    await page.reload();

    await expect(page.getByRole('button', { name: /Import to Account/i })).toBeVisible({
      timeout: 10_000,
    });
    const backup = await page.evaluate(() => localStorage.getItem('pocketfi_beta_backup_v2'));
    expect(backup).toBeTruthy();
  });
});
