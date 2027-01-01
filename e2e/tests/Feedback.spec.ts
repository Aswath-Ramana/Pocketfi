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

const SHEET = 'Feedback';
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

          const navRes = await p.goto('/#/app/feedback', {
            waitUntil: 'domcontentloaded',
            timeout: 20_000,
          });
          if (navRes && (navRes.status() === 401 || navRes.status() === 429)) {
            return {
              status: 'FAIL',
              error: `HTTP ${navRes.status()} loading /#/app/feedback`,
            };
          }

          await p.waitForTimeout(400);
          await expect(p.getByRole('heading', { name: /Share Feedback/i })).toBeVisible({
            timeout: 10_000,
          });

          const subjectInput = p.locator('#feedback-subject');
          const messageInput = p.locator('textarea');
          const submitBtn = p.getByRole('button', { name: /Submit Feedback/i });

          if (c.testId === 'ST-006') {
            const ticketsRes = await apiRequestWith429Backoff(
              p.request,
              'GET',
              '/api/v1/support/tickets',
              { headers: getOriginHeaders() }
            );
            if (ticketsRes.status() >= 500) {
              return {
                status: 'FAIL',
                error: `GET /api/v1/support/tickets returned HTTP ${ticketsRes.status()}`,
              };
            }
            await expect(subjectInput).toBeVisible();
            await expect(messageInput).toBeVisible();
            await expect(submitBtn).toBeVisible();
            return {
              status: consoleErrors.length === 0 ? 'PASS' : 'FAIL',
              notes: `Support feedback form visible; GET /api/v1/support/tickets returned HTTP ${ticketsRes.status()}.`,
              error: consoleErrors.length ? consoleErrors.join('; ') : null,
            };
          }

          if (c.testId === 'FB-NEW-001') {
            const uniqueSubject = `CSV date parse ${Date.now()}`;
            await p.locator('select').first().selectOption('bug');
            await subjectInput.fill(uniqueSubject);
            await messageInput.fill('DD/MM/YYYY row skipped');
            await submitBtn.click();
            await p.waitForTimeout(300);

            const bannerVisible = await p
              .getByText(/Feedback logged successfully/i)
              .first()
              .isVisible()
              .catch(() => false);
            const entryVisible = await p
              .getByText(uniqueSubject)
              .first()
              .isVisible()
              .catch(() => false);
            return {
              status: bannerVisible && entryVisible && consoleErrors.length === 0 ? 'PASS' : 'FAIL',
              notes: `Submitted feedback entry (banner=${bannerVisible}, inHistory=${entryVisible}).`,
              error: consoleErrors.length ? consoleErrors.join('; ') : null,
            };
          }

          if (c.testId === 'FB-NEW-002') {
            // Blank submit should be blocked by HTML5 required
            const subjectRequired = await subjectInput.getAttribute('required');
            const msgRequired = await messageInput.getAttribute('required');
            await subjectInput.fill('   ');
            await messageInput.fill('   ');
            const historyBefore = await p
              .getByText(/Submission History/i)
              .first()
              .innerText()
              .catch(() => '');
            await submitBtn.click();
            await p.waitForTimeout(250);
            const bannerShown = await p
              .getByText(/Feedback logged successfully/i)
              .first()
              .isVisible()
              .catch(() => false);
            const historyAfter = await p
              .getByText(/Submission History/i)
              .first()
              .innerText()
              .catch(() => '');
            const blocked = !bannerShown && historyBefore === historyAfter;
            return {
              status:
                subjectRequired !== null && msgRequired !== null && blocked ? 'PASS' : 'FAIL',
              notes: `Required attrs present (subject=${subjectRequired !== null}, message=${msgRequired !== null}); whitespace submit blocked=${blocked}.`,
            };
          }

          // FB-NEW-003: Empty state & "Write Feedback" focus action
          const writeBtn = p.getByRole('button', { name: /Write Feedback/i }).first();
          if (await writeBtn.isVisible().catch(() => false)) {
            await writeBtn.click();
            await p.waitForTimeout(150);
            const focused = await subjectInput.evaluate((el) => document.activeElement === el);
            return {
              status: focused ? 'PASS' : 'FAIL',
              notes: `Empty state "Write Feedback" button focused #feedback-subject: ${focused}.`,
            };
          }

          // If submissions already exist in state, verify history renders and input is focusable
          await subjectInput.focus();
          const isFocused = await subjectInput.evaluate((el) => document.activeElement === el);
          const historyVisible = await p
            .getByText(/Submission History/i)
            .first()
            .isVisible()
            .catch(() => false);
          return {
            status: isFocused && historyVisible ? 'PASS' : 'FAIL',
            notes: `Feedback history visible (existing records present) and #feedback-subject focusable=${isFocused}.`,
          };
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
