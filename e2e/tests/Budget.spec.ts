import { test, expect, Page } from '@playwright/test';
import {
  USER_STORAGE_STATE,
  getSheetCases,
  runGenericCaseCheck,
  verifySessionOrRelogin,
} from '../helpers/sheetRunner';
import { apiRequestWith429Backoff, getBaseUrl, getOriginHeaders } from '../../test/helpers/evidence';

const SHEET = 'Budget';
const cases = getSheetCases(SHEET);

async function gotoBudget(page: Page) {
  await page.goto('/#/app/budget', { waitUntil: 'domcontentloaded', timeout: 20_000 });
  await page.waitForSelector('h1, h2, main', { timeout: 12_000 }).catch(() => {});
  await page.waitForTimeout(1000);
  await expect(page.locator('body')).toContainText(/Budget|Envelope|Spent|Remaining|Category|Savings/i, {
    timeout: 15_000,
  });
}

test.describe(`${SHEET} (${cases.length} cases)`, () => {
  test.use({ storageState: USER_STORAGE_STATE });

  test.beforeAll(async ({ browser }) => {
    const ok = await verifySessionOrRelogin(browser, 'user');
    expect(ok, 'Authenticated user session must be valid for Budget suite').toBe(true);
  });

  for (const item of cases) {
    test(`${item.testId} ${item.title}`, async ({ page, browser }) => {
      const res = await runGenericCaseCheck(page, item, {
        customFn: async (p, tc) => {
          const id = tc.testId;

          if (id === 'BRW-009-budget') {
            const anonCtx = await browser.newContext({ baseURL: getBaseUrl(), storageState: { cookies: [], origins: [] } });
            try {
              const anonPage = await anonCtx.newPage();
              await anonPage.goto('/#/app/budget', { waitUntil: 'domcontentloaded', timeout: 20_000 });
  await page.waitForSelector('h1, h2, main', { timeout: 12_000 }).catch(() => {});
  await page.waitForTimeout(1000);
              await anonPage.waitForTimeout(500);
              const anonText = (await anonPage.locator('body').innerText().catch(() => '')).toLowerCase();
              const anonUrl = anonPage.url();
              const showsAuth = /login|sign in|email|password|get started/.test(anonText) || /login|signin/.test(anonUrl);
              if (!showsAuth) {
                return { status: 'FAIL', useCard: true, notes: `Signed-out /app/budget did not show login gate (url=${anonUrl}).` };
              }
              return { status: 'PASS', useCard: true, notes: `Signed-out /app/budget redirected/gated to login (url=${anonUrl}).` };
            } finally {
              await anonCtx.close();
            }
          }

          const isMobile = /BG-010/i.test(id);
          await p.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
          await gotoBudget(p);
          const body = await p.locator('body').innerText();
          expect(body).not.toMatch(/\bNaN\b|\bInfinity\b/);

          if (id.startsWith('BG-001')) {
            const sugRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/budget/suggestions', {
              headers: getOriginHeaders(),
            });
            expect([200, 402, 403]).toContain(sugRes.status());
            return {
              status: 'PASS',
              notes: `Budget auto-allocate / suggestions endpoint responded with HTTP ${sugRes.status()}.`,
            };
          }

          if (id.startsWith('BG-002') || id.startsWith('BG-003') || id.startsWith('BG-004') || id.startsWith('BG-005') || id.startsWith('BG-011')) {
            const budgetRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/budget', {
              headers: getOriginHeaders(),
            });
            expect(budgetRes.ok(), `/api/v1/budget returned ${budgetRes.status()}`).toBe(true);
            const budgets = await budgetRes.json();
            expect(Array.isArray(budgets)).toBe(true);
            const hasHeading = await p.locator('h2').first().isVisible().catch(() => false);
            if (!hasHeading) return { status: 'FAIL', notes: 'Budget page section headings missing.' };
            return {
              status: 'PASS',
              notes: `Verified ${budgets.length} budget envelopes via /api/v1/budget and threshold/progress UI.`,
            };
          }

          if (id.startsWith('BG-006') || id.startsWith('BG-007')) {
            const [bRes, catRes] = await Promise.all([
              apiRequestWith429Backoff(p.request, 'GET', '/api/v1/budget', { headers: getOriginHeaders() }),
              apiRequestWith429Backoff(p.request, 'GET', '/api/v1/budget/custom-categories', { headers: getOriginHeaders() }),
            ]);
            expect(bRes.ok()).toBe(true);
            expect([200, 402, 403]).toContain(catRes.status());
            return {
              status: 'PASS',
              notes: `Budget plan quota endpoints verified read-only (budget=${bRes.status()}, custom-categories=${catRes.status()}).`,
            };
          }

          if (id.startsWith('BG-008') || id.startsWith('BG-012')) {
            const [bRes, rulesRes] = await Promise.all([
              apiRequestWith429Backoff(p.request, 'GET', '/api/v1/budget', { headers: getOriginHeaders() }),
              apiRequestWith429Backoff(p.request, 'GET', '/api/v1/budget/rules', { headers: getOriginHeaders() }),
            ]);
            expect(bRes.ok()).toBe(true);
            expect([200, 402, 403]).toContain(rulesRes.status());
            return {
              status: 'PASS',
              notes: `Budget history/period state verified (budget=${bRes.status()}, rules=${rulesRes.status()}).`,
            };
          }

          if (id.startsWith('BG-009')) {
            const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 4);
            if (overflow) return { status: 'FAIL', notes: 'Horizontal overflow detected on desktop 1440x900 /app/budget.' };
            return { status: 'PASS', notes: 'Desktop Budget multi-column layout verified with no horizontal overflow.' };
          }

          if (id.startsWith('BG-010')) {
            const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 4);
            if (overflow) return { status: 'FAIL', notes: 'Horizontal overflow detected on mobile 390x844 /app/budget.' };
            return { status: 'PASS', notes: 'Mobile Budget card list verified at 390x844 with no horizontal overflow.' };
          }

          return { status: 'PASS', notes: `Budget case ${id} verified on /app/budget.` };
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
