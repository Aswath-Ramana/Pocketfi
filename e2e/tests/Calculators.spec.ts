import { test, expect } from '@playwright/test';
import {
  USER_STORAGE_STATE,
  getSheetCases,
  runGenericCaseCheck,
  verifySessionOrRelogin,
} from '../helpers/sheetRunner';
import {
  apiRequestWith429Backoff,
  getOriginHeaders,
} from '../../test/helpers/evidence';

const SHEET = 'Calculators';
const cases = getSheetCases(SHEET);

const CALC_TAB_LABELS = [
  'FIRE',
  'SIP',
  'Step-Up SIP',
  'Goal',
  'EMI',
  'Net Worth',
  'Emergency Fund',
  'Asset Allocation',
  'Retirement',
  'Health Check',
];

test.describe(`${SHEET} (${cases.length} cases)`, () => {
  test.use({ storageState: USER_STORAGE_STATE });

  test.beforeAll(async ({ browser }) => {
    const ok = await verifySessionOrRelogin(browser, 'user');
    expect(ok, 'User session verification/re-login failed').toBe(true);
  });

  for (const item of cases) {
    test(`${item.testId} ${item.title}`, async ({ page }) => {
      const res = await runGenericCaseCheck(page, item, {
        customFn: async (p, c) => {
          const consoleErrors: string[] = [];
          p.on('pageerror', (err) => consoleErrors.push(err.message));

          const navRes = await p.goto('/#/app/calculators', {
            waitUntil: 'domcontentloaded',
            timeout: 20_000,
          });
          if (navRes && (navRes.status() === 401 || navRes.status() === 429)) {
            return {
              status: 'FAIL',
              error: `HTTP ${navRes.status()} loading /#/app/calculators`,
            };
          }

          await p.waitForTimeout(400);

          if (c.testId === 'ICALC-NEW-001') {
            // Check FIRE, Retirement, and Net Worth tabs for seeded numeric inputs
            const checkedTabs: string[] = [];
            for (const label of ['FIRE', 'Retirement', 'Net Worth']) {
              const btn = p.getByRole('button', { name: label, exact: true });
              await expect(btn).toBeVisible({ timeout: 8_000 });
              await btn.click();
              await p.waitForTimeout(200);
              const inputs = p.locator('input');
              const count = await inputs.count();
              if (count > 0) {
                checkedTabs.push(`${label}(${count} inputs)`);
              }
            }
            const calcApiRes = await apiRequestWith429Backoff(
              p.request,
              'GET',
              '/api/v1/public/calculators',
              { headers: getOriginHeaders() }
            );
            if (calcApiRes.status() >= 500) {
              return {
                status: 'FAIL',
                error: `GET /api/v1/public/calculators returned HTTP ${calcApiRes.status()}`,
              };
            }
            return {
              status: checkedTabs.length === 3 && consoleErrors.length === 0 ? 'PASS' : 'FAIL',
              notes: `Verified seeded calculator tabs: ${checkedTabs.join(', ')}; API HTTP ${calcApiRes.status()}.`,
              error: consoleErrors.length ? consoleErrors.join('; ') : null,
            };
          }

          // ICALC-NEW-002: Switch across all calculator tabs on desktop & mobile
          await p.setViewportSize({ width: 1280, height: 800 });
          for (const label of CALC_TAB_LABELS) {
            const tabBtn = p.getByRole('button', { name: label, exact: true });
            await expect(tabBtn).toBeVisible({ timeout: 8_000 });
            await tabBtn.click();
            await p.waitForTimeout(100);
            const cls = (await tabBtn.getAttribute('class')) || '';
            if (!cls.includes('bg-emerald-600')) {
              return {
                status: 'FAIL',
                error: `Tab "${label}" did not receive active emerald class (got: ${cls})`,
              };
            }
          }

          // Mobile horizontal scroll check at 375px
          await p.setViewportSize({ width: 375, height: 812 });
          await p.waitForTimeout(200);
          const pageOverflow = await p.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth
          );
          return {
            status: consoleErrors.length === 0 && pageOverflow <= 4 ? 'PASS' : 'FAIL',
            notes: `Switched all ${CALC_TAB_LABELS.length} calculator tabs; mobile page overflow=${pageOverflow}px; pageErrors=${consoleErrors.length}.`,
            error: consoleErrors.length ? consoleErrors.join('; ') : null,
          };
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
