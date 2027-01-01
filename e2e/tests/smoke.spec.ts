import { test, expect } from '@playwright/test';

const PUBLIC_CALC_SLUGS = [
  'fire-calculator',
  'sip-calculator',
  'step-up-sip-calculator',
  'financial-health-check',
  'goal-calculator',
  'emi-calculator',
  'net-worth-calculator',
  'emergency-fund-calculator',
  'asset-allocation-calculator',
  'retirement-calculator',
];

test.describe('Public Smoke & Theme @smoke', () => {
  test('WEB-001 LAND-NEW-001 Landing page hero, CTAs, and 375px mobile layout @smoke', async ({ page }) => {
    await page.goto('/#/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: /Start Free|Open Workspace|Open App/i }).first()).toBeVisible();

    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(overflow).toBeFalsy();
  });

  test('WEB-002..005 BRW-001..003 Public marketing pages load cleanly @smoke', async ({ page }) => {
    for (const path of ['/#/features', '/#/pricing', '/#/security', '/#/about', '/#/contact', '/#/faq']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
  });

  test('WEB-008 WEB-020 LEG-NEW-001 Legal & DPDP policy routes render @smoke', async ({ page }) => {
    for (const path of ['/#/terms', '/#/privacy', '/#/refund-policy', '/#/cancellation-policy']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
    await page.goto('/#/privacy');
    await expect(page.locator('body')).toContainText(/24 hours|30 days|DPDP/i);
  });

  test('CALC-001..005 TOOL-NEW-001 Public tools hub and all 10 calculator slugs @smoke', async ({ page }) => {
    await page.goto('/#/tools');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    for (const slug of PUBLIC_CALC_SLUGS) {
      await page.goto(`/#/tools/${slug}`);
      await expect(page.locator('main')).toBeVisible();
    }
  });

  test('LRN-001..003 PLRN-NEW-001 Public learn hub and invalid slug fallback @smoke', async ({ page }) => {
    await page.goto('/#/learn');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    await page.goto('/#/learn/non-existent-article-slug-xyz');
    await expect(page.locator('body')).toContainText(/not found|back to learn|learn/i);
  });

  test('THM-NEW-001 Light/Dark theme toggle persists in pocketfi_ui_prefs_v1 @smoke', async ({ page }) => {
    await page.goto('/#/pricing');
    const toggle = page.getByRole('button', { name: 'Toggle theme' });
    await expect(toggle).toBeVisible();

    const beforeDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    await toggle.click();
    const afterDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    expect(afterDark).toBe(!beforeDark);

    const stored = await page.evaluate(() => localStorage.getItem('pocketfi_ui_prefs_v1'));
    expect(stored).toBeTruthy();
    expect(JSON.parse(stored!).theme).toBe(afterDark ? 'dark' : 'light');

    await page.reload();
    const afterReloadDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    expect(afterReloadDark).toBe(afterDark);
  });
});
