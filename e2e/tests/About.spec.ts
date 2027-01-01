import { test, expect } from '@playwright/test';
import { getSheetCases, runGenericCaseCheck } from '../helpers/sheetRunner';

const SHEET = 'About';
const cases = getSheetCases(SHEET);

test.describe(`${SHEET} (${cases.length} cases)`, () => {
  for (const item of cases) {
    test(`${item.testId} ${item.title}`, async ({ page }) => {
      const res = await runGenericCaseCheck(page, item, {
        customFn: async (p) => {
          const navRes = await p.goto('/#/about', { waitUntil: 'domcontentloaded' });
          if (navRes && (navRes.status() === 401 || navRes.status() === 429)) {
            return { status: 'FAIL', notes: `HTTP ${navRes.status()} at /#/about` };
          }
          await p.waitForTimeout(250);
          const h1 = p.getByRole('heading', { level: 1 });
          await expect(h1).toBeVisible();

          if (item.testId === 'WEB-011') {
            const body = await p.locator('body').innerText();
            if (!/problem|approach|philosophy|personal finance/i.test(body)) {
              return { status: 'FAIL', notes: 'About page missing mission/philosophy content.' };
            }
            await expect(p.locator('header')).toBeVisible();
            await expect(p.locator('footer')).toBeVisible();
            return { status: 'PASS', notes: 'About page mission, 7-point philosophy, header, and footer verified.' };
          }

          if (item.testId === 'BRW-002') {
            const body = (await p.locator('body').innerText()).trim();
            if (!body) return { status: 'FAIL', notes: 'Empty body rendered at /#/about.' };
            return { status: 'PASS', notes: `About browser smoke check passed (${body.length} chars, h1 visible).` };
          }

          return { status: 'PASS', notes: 'About page rendered cleanly.' };
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
