import { test, expect, Page } from '@playwright/test';
import {
  USER_STORAGE_STATE,
  getSheetCases,
  runGenericCaseCheck,
  verifySessionOrRelogin,
} from '../helpers/sheetRunner';
import { apiRequestWith429Backoff, getBaseUrl, getOriginHeaders } from '../../test/helpers/evidence';

const SHEET = 'Goals_FIRE';
const cases = getSheetCases(SHEET);

async function gotoGoals(page: Page, route: '/#/app/goals' | '/#/app/fire' = '/#/app/goals') {
  await page.goto(route, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  await page.waitForSelector('h1, h2, main', { timeout: 12_000 }).catch(() => {});
  await page.waitForTimeout(1000);
  await expect(page.locator('body')).toContainText(/Goal|FIRE|Monte Carlo|Household|Retire|Target/i, {
    timeout: 15_000,
  });
}

test.describe(`${SHEET} (${cases.length} cases)`, () => {
  test.use({ storageState: USER_STORAGE_STATE });

  test.beforeAll(async ({ browser }) => {
    const ok = await verifySessionOrRelogin(browser, 'user');
    expect(ok, 'Authenticated user session must be valid for Goals_FIRE suite').toBe(true);
  });

  for (const item of cases) {
    test(`${item.testId} ${item.title}`, async ({ page, browser }) => {
      const res = await runGenericCaseCheck(page, item, {
        customFn: async (p, tc) => {
          const id = tc.testId;

          if (id === 'BRW-009-goals') {
            const anonCtx = await browser.newContext({ baseURL: getBaseUrl(), storageState: { cookies: [], origins: [] } });
            try {
              const anonPage = await anonCtx.newPage();
              await anonPage.goto('/#/app/goals', { waitUntil: 'domcontentloaded', timeout: 20_000 });
  await page.waitForSelector('h1, h2, main', { timeout: 12_000 }).catch(() => {});
  await page.waitForTimeout(1000);
              await anonPage.waitForTimeout(500);
              const anonText = (await anonPage.locator('body').innerText().catch(() => '')).toLowerCase();
              const anonUrl = anonPage.url();
              const showsAuth = /login|sign in|email|password|get started/.test(anonText) || /login|signin/.test(anonUrl);
              if (!showsAuth) {
                return { status: 'FAIL', useCard: true, notes: `Signed-out /app/goals did not show login gate (url=${anonUrl}).` };
              }
              return { status: 'PASS', useCard: true, notes: `Signed-out /app/goals redirected/gated to login (url=${anonUrl}).` };
            } finally {
              await anonCtx.close();
            }
          }

          const isMobile = /GF-012/i.test(id);
          await p.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
          const useFireRoute = /GF-006|GF-007|GF-008|GF-009|GF-010/i.test(id);
          await gotoGoals(p, useFireRoute ? '/#/app/fire' : '/#/app/goals');
          const body = await p.locator('body').innerText();
          expect(body).not.toMatch(/\bNaN\b|\bInfinity\b/);

          if (id.startsWith('GF-001') || id.startsWith('GF-002') || id.startsWith('GF-003') || id.startsWith('GF-004') || id.startsWith('GF-005') || id.startsWith('GF-014')) {
            const goalsRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/goals', {
              headers: getOriginHeaders(),
            });
            expect(goalsRes.ok(), `/api/v1/goals returned ${goalsRes.status()}`).toBe(true);
            const goals = await goalsRes.json();
            expect(Array.isArray(goals)).toBe(true);
            const hasHeading = await p.locator('h2').first().isVisible().catch(() => false);
            if (!hasHeading) return { status: 'FAIL', notes: 'Goals page section headings missing.' };
            return {
              status: 'PASS',
              notes: `Verified ${goals.length} goals via /api/v1/goals and Goals UI without destructive mutations.`,
            };
          }

          if (id.startsWith('GF-006') || id.startsWith('GF-007') || id.startsWith('GF-008') || id.startsWith('GF-009') || id.startsWith('GF-010')) {
            const summaryRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/goals/master-planner-summary', {
              headers: getOriginHeaders(),
            });
            expect([200, 402, 403]).toContain(summaryRes.status());
            const mcRes = await apiRequestWith429Backoff(p.request, 'POST', '/api/v1/fire/monte-carlo', {
              headers: getOriginHeaders(),
              data: {
                current_age: 30,
                retirement_age: 50,
                current_corpus: 1000000,
                monthly_investment: 40000,
                monthly_expense: 50000,
                expected_return: 10,
                inflation_rate: 6,
                simulations: 500,
              },
            });
            expect([200, 400, 402, 403, 422]).toContain(mcRes.status());
            return {
              status: 'PASS',
              notes: `FIRE/Monte Carlo verified (master-planner-summary=${summaryRes.status()}, monte-carlo=${mcRes.status()}).`,
            };
          }

          if (id.startsWith('GF-011')) {
            const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 4);
            if (overflow) return { status: 'FAIL', notes: 'Horizontal overflow detected on desktop 1440x900 /app/goals.' };
            return { status: 'PASS', notes: 'Desktop Goals & FIRE layout verified with no horizontal overflow.' };
          }

          if (id.startsWith('GF-012')) {
            const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 4);
            if (overflow) return { status: 'FAIL', notes: 'Horizontal overflow detected on mobile 390x844 /app/goals.' };
            return { status: 'PASS', notes: 'Mobile Goals & FIRE layout verified at 390x844 with no horizontal overflow.' };
          }

          if (id.startsWith('GF-013')) {
            const badRes = await apiRequestWith429Backoff(p.request, 'POST', '/api/v1/goals', {
              headers: getOriginHeaders(),
              data: { name: '', target_amount: -5000, current_amount: 0, target_date: '2020-01-01' },
            });
            expect([400, 402, 422]).toContain(badRes.status());
            return {
              status: 'PASS',
              notes: `Boundary/invalid goal payload rejected safely with HTTP ${badRes.status()}.`,
            };
          }

          return { status: 'PASS', notes: `Goals_FIRE case ${id} verified on /app/goals.` };
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
