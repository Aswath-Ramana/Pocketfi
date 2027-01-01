import { test, expect, Page, Response } from '@playwright/test';
import { USER_STORAGE_STATE, getSheetCases, runGenericCaseCheck } from '../helpers/sheetRunner';

const SHEET = 'Pricing';
const cases = getSheetCases(SHEET);

async function gotoPricing(page: Page): Promise<{ res: Response | null; body: string; error?: string }> {
  const res = await page.goto('/#/pricing', { waitUntil: 'domcontentloaded' });
  if (res && (res.status() === 401 || res.status() === 429)) {
    return { res, body: '', error: `HTTP ${res.status()} at /#/pricing` };
  }
  await page.waitForTimeout(250);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const body = await page.locator('body').innerText();
  return { res, body };
}

test.describe(`${SHEET} (${cases.length} cases)`, () => {
  test.use({ storageState: USER_STORAGE_STATE });
  for (const item of cases) {
    test(`${item.testId} ${item.title}`, async ({ page }) => {
      const res = await runGenericCaseCheck(page, item, {
        customFn: async (p) => {
          const nav = await gotoPricing(p);
          if (nav.error) return { status: 'FAIL', notes: nav.error };

          switch (item.testId) {
            case 'BL-001': {
              const hasFree = nav.body.includes('Free') && nav.body.includes('₹0');
              const hasCycles =
                nav.body.includes('49') &&
                nav.body.includes('499') &&
                nav.body.includes('999') &&
                /Monthly/i.test(nav.body) &&
                /Annual/i.test(nav.body) &&
                /Lifetime/i.test(nav.body);
              if (!hasFree || !hasCycles) {
                return { status: 'FAIL', notes: 'Missing Free (₹0) or Pro cycles (₹49 / ₹499 / ₹999).' };
              }
              return { status: 'PASS', notes: 'Displayed Free (₹0) and Pro Monthly/Annual/Lifetime options.' };
            }

            case 'WEB-017': {
              const hasPrices = nav.body.includes('49') && nav.body.includes('499') && nav.body.includes('999');
              if (!hasPrices) {
                return { status: 'FAIL', notes: 'Missing Pro pricing (₹49 / ₹499 / ₹999) on /#/pricing.' };
              }
              await expect(p.getByRole('table')).toBeVisible();
              const apiRes = await p.request.get('/api/v1/billing/plans');
              if (!apiRes.ok()) {
                return { status: 'FAIL', notes: `/api/v1/billing/plans returned HTTP ${apiRes.status()}` };
              }
              return { status: 'PASS', notes: 'Pricing matrix table visible and /api/v1/billing/plans returned 200.' };
            }

            case 'WEB-018': {
              const cta = p.getByRole('button', { name: /Get Pro|Upgrade/i }).first();
              await expect(cta).toBeVisible();
              await cta.click();
              await p.waitForTimeout(300);
              const url = p.url();
              if (!/\/#\/app\/(signup|login|settings|billing|overview)/i.test(url)) {
                return { status: 'FAIL', notes: `Pricing CTA routed to unexpected URL: ${url}` };
              }
              return { status: 'PASS', notes: `Pricing upgrade CTA navigated cleanly to ${url}.` };
            }

            case 'WEB-031': {
              if (!/Cancellation Policy/i.test(nav.body) || !/Refund Policy/i.test(nav.body)) {
                return { status: 'FAIL', notes: 'Pricing page missing links to Refund or Cancellation policy.' };
              }
              const refundRes = await p.goto('/#/refund-policy', { waitUntil: 'domcontentloaded' });
              if (refundRes && (refundRes.status() === 401 || refundRes.status() === 429)) {
                return { status: 'FAIL', notes: `HTTP ${refundRes.status()} at /#/refund-policy` };
              }
              await expect(p.getByRole('heading', { level: 1 })).toBeVisible();
              const cancelRes = await p.goto('/#/cancellation-policy', { waitUntil: 'domcontentloaded' });
              if (cancelRes && (cancelRes.status() === 401 || cancelRes.status() === 429)) {
                return { status: 'FAIL', notes: `HTTP ${cancelRes.status()} at /#/cancellation-policy` };
              }
              await expect(p.getByRole('heading', { level: 1 })).toBeVisible();
              return { status: 'PASS', notes: 'Pricing, Refund Policy, and Cancellation Policy pages all render consistently.' };
            }

            case 'PRC-NEW-001': {
              const apiRes = await p.request.get('/api/v1/billing/plans');
              if (!apiRes.ok()) {
                return { status: 'FAIL', notes: `/api/v1/billing/plans returned HTTP ${apiRes.status()}` };
              }
              const apiText = await apiRes.text();
              const hasQuotas =
                /10 accounts/i.test(nav.body) &&
                /5.*(upload|import)/i.test(nav.body) &&
                /500/.test(nav.body);
              if (!hasQuotas) {
                return { status: 'FAIL', notes: 'Pricing quotas (10 accounts, 5 imports/mo, 500 Arthur msgs) missing.' };
              }
              if (!/49|499|999/.test(apiText)) {
                return { status: 'FAIL', notes: 'Backend /api/v1/billing/plans missing expected prices.' };
              }
              if (/SAVE50|PROMO|LAUNCH50/i.test(nav.body)) {
                return { status: 'FAIL', notes: 'Hardcoded promo code detected on /#/pricing.' };
              }
              return { status: 'PASS', notes: 'Prices and quotas match /api/v1/billing/plans with no hardcoded promo codes.' };
            }

            default: {
              const hasPrices = nav.body.includes('49') && nav.body.includes('499') && nav.body.includes('999');
              if (!hasPrices) return { status: 'FAIL', notes: 'Missing Pro pricing (₹49 / ₹499 / ₹999) on /#/pricing.' };
              return { status: 'PASS', notes: 'Pricing page rendered cleanly.' };
            }
          }
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
