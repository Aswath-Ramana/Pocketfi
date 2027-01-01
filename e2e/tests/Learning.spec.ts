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

const SHEET = 'Learning';
const cases = getSheetCases(SHEET);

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

          const navRes = await p.goto('/#/app/learning', {
            waitUntil: 'domcontentloaded',
            timeout: 20_000,
          });
          if (navRes && (navRes.status() === 401 || navRes.status() === 429)) {
            return {
              status: 'FAIL',
              error: `HTTP ${navRes.status()} loading /#/app/learning`,
            };
          }

          await p.waitForTimeout(400);
          await expect(p.getByRole('heading', { name: /PocketFi Academy/i })).toBeVisible({
            timeout: 10_000,
          });

          const progressText = p.locator('text=/\\d+\\/\\d+\\s*·\\s*\\d+%/').first();
          await expect(progressText).toBeVisible({ timeout: 8_000 });
          const initialProgress = (await progressText.innerText()).trim();

          // Check learning lessons API
          const lessonsRes = await apiRequestWith429Backoff(
            p.request,
            'GET',
            '/api/v1/learning/lessons',
            { headers: getOriginHeaders() }
          );
          if (lessonsRes.status() >= 500) {
            return {
              status: 'FAIL',
              error: `GET /api/v1/learning/lessons returned HTTP ${lessonsRes.status()}`,
            };
          }

          if (c.testId === 'ILRN-NEW-001') {
            const readBtn = p.getByRole('button', { name: /Read Lesson/i }).first();
            await expect(readBtn).toBeVisible({ timeout: 8_000 });
            await readBtn.click();
            await p.waitForTimeout(250);

            const takeawaysVisible = await p
              .getByText(/Key Takeaways/i)
              .first()
              .isVisible()
              .catch(() => false);
            if (!takeawaysVisible) {
              return { status: 'FAIL', error: 'Lesson modal did not display Key Takeaways.' };
            }

            const markBtn = p
              .getByRole('button', { name: /Mark Complete|Mark Incomplete/i })
              .first();
            await markBtn.click();
            await p.waitForTimeout(200);
            const closeBtn = p.getByRole('button', { name: /^Close$/i }).first();
            await closeBtn.click();
            await p.waitForTimeout(200);

            const updatedProgress = (await progressText.innerText()).trim();
            return {
              status: updatedProgress !== initialProgress && consoleErrors.length === 0 ? 'PASS' : 'FAIL',
              notes: `Opened lesson modal, verified Key Takeaways, toggled completion (${initialProgress} -> ${updatedProgress}), API HTTP ${lessonsRes.status()}.`,
              error: consoleErrors.length ? consoleErrors.join('; ') : null,
            };
          }

          // ILRN-NEW-002: Toggle completed lesson back to incomplete
          const toggleBtn = p
            .getByRole('button', { name: /^Done$|^Mark complete$/i })
            .first();
          await expect(toggleBtn).toBeVisible({ timeout: 8_000 });
          const labelBefore = (await toggleBtn.innerText()).trim();
          await toggleBtn.click();
          await p.waitForTimeout(250);
          const afterToggleProgress = (await progressText.innerText()).trim();
          // Restore original toggle state to keep test data clean
          await toggleBtn.click();
          await p.waitForTimeout(150);

          return {
            status: afterToggleProgress !== initialProgress && consoleErrors.length === 0 ? 'PASS' : 'FAIL',
            notes: `Toggled lesson button "${labelBefore}" (${initialProgress} -> ${afterToggleProgress}) and restored state.`,
            error: consoleErrors.length ? consoleErrors.join('; ') : null,
          };
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
