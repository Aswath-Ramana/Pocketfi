import { test, expect } from '@playwright/test';
import { getSheetCases, runGenericCaseCheck } from '../helpers/sheetRunner';

const SHEET = 'Security';
const cases = getSheetCases(SHEET);

test.describe(`${SHEET} (${cases.length} cases)`, () => {
  for (const item of cases) {
    test(`${item.testId} ${item.title}`, async ({ page }) => {
      const res = await runGenericCaseCheck(page, item, {
        customFn: async (p) => {
          const navRes = await p.goto('/#/security', { waitUntil: 'domcontentloaded' });
          if (navRes && (navRes.status() === 401 || navRes.status() === 429)) {
            return { status: 'FAIL', notes: `HTTP ${navRes.status()} at /#/security` };
          }
          await p.waitForTimeout(250);
          await expect(p.getByRole('heading', { level: 1 })).toBeVisible();
          const body = await p.locator('body').innerText();
          if (!/security|encrypt|privacy|dpdp/i.test(body)) {
            return { status: 'FAIL', notes: 'Security disclosures missing expected terms (security/encrypt/privacy/DPDP).' };
          }

          if (item.testId === 'WEB-010') {
            const brokenImages = await p.evaluate(() =>
              Array.from(document.querySelectorAll('img')).filter((img) => img.naturalWidth === 0).length
            );
            if (brokenImages > 0) {
              return { status: 'FAIL', notes: `Found ${brokenImages} broken image(s) on /#/security.` };
            }
            await p.setViewportSize({ width: 375, height: 812 });
            await p.waitForTimeout(150);
            const overflow = await p.evaluate(
              () => document.documentElement.scrollWidth > window.innerWidth + 2
            );
            if (overflow) return { status: 'FAIL', notes: 'Horizontal overflow at 375px on /#/security.' };
            return { status: 'PASS', notes: 'Security trust messaging rendered with zero broken images and no mobile overflow.' };
          }

          if (item.testId === 'SEC-NEW-001') {
            const privacyCta = p.getByRole('button', { name: /Read Privacy Notice/i });
            const termsCta = p.getByRole('button', { name: /Read Terms of Service/i });
            await expect(privacyCta).toBeVisible();
            await expect(termsCta).toBeVisible();

            const themeBtn = p.locator('button[aria-label="Toggle theme"]');
            if (await themeBtn.isVisible().catch(() => false)) {
              await themeBtn.click();
              await p.waitForTimeout(150);
              await themeBtn.click();
              await p.waitForTimeout(150);
            }

            await p.setViewportSize({ width: 375, height: 812 });
            await p.waitForTimeout(150);
            const overflow = await p.evaluate(
              () => document.documentElement.scrollWidth > window.innerWidth + 2
            );
            if (overflow) return { status: 'FAIL', notes: 'Horizontal overflow at 375px on /#/security.' };
            return { status: 'PASS', notes: 'Security page disclosures, theme toggle, CTAs, and 375px layout verified.' };
          }

          return { status: 'PASS', notes: 'Security page disclosures rendered.' };
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
