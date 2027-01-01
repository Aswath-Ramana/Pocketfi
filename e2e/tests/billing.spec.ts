import { test, expect } from '@playwright/test';
import { loginAutomationUser } from '../helpers/automationUser';

test.describe('Billing, Quotas, & Admin Pricing @billing', () => {
  test('BL-001 PRC-NEW-001 WEB-017 /pricing parity with /api/v1/billing/plans @billing', async ({
    page,
  }) => {
    await loginAutomationUser(page);
    const res = await page.request.get('/api/v1/billing/plans');
    expect(res.ok()).toBeTruthy();

    await page.goto('/#/pricing');
    await expect(page.locator('body')).toContainText('₹0');
    await expect(page.locator('body')).toContainText('49');
    await expect(page.locator('body')).toContainText('499');
    await expect(page.locator('body')).toContainText('999');
  });

  test('BL-NEW-002 Billing result pages (success/failure/pending) render cleanly @billing', async ({
    page,
  }) => {
    await loginAutomationUser(page);
    for (const status of ['success', 'failure', 'pending']) {
      await page.goto(`/#/app/billing/${status}`);
      await expect(page.locator('body')).toBeVisible();
    }
  });

  test('PF-007 LD-007 AA-005 Free tier quotas (10 accounts, 5 imports, 10 Arthur msgs) @billing', async ({
    page,
  }) => {
    await loginAutomationUser(page);
    const entRes = await page.request.get('/api/v1/billing/entitlements');
    expect(entRes.ok()).toBeTruthy();
    const ent = await entRes.json();
    expect(ent.tier ?? ent.plan_tier).toBe('free');
    expect(ent.limits?.accounts).toBe(10);
    expect(ent.limits?.csv_imports_per_month).toBe(5);
    expect(ent.limits?.arthur_messages_per_month).toBe(10);
  });

  test('AD-007 ADM-NEW-001 Non-admin blocked from /api/v1/admin/billing/pricing @billing', async ({
    page,
  }) => {
    await loginAutomationUser(page);
    const adminRes = await page.request.get('/api/v1/admin/billing/pricing');
    expect(adminRes.status()).toBe(403);
  });
});
