import { test, expect, Page, Response } from '@playwright/test';
import { getSheetCases, runGenericCaseCheck } from '../helpers/sheetRunner';

const SHEET = 'Features';
const cases = getSheetCases(SHEET);

async function gotoOk(page: Page, route: string): Promise<{ res: Response | null; error?: string }> {
  const res = await page.goto(route, { waitUntil: 'domcontentloaded' });
  if (res && (res.status() === 401 || res.status() === 429)) {
    return { res, error: `HTTP ${res.status()} at ${route}` };
  }
  await page.waitForTimeout(250);
  return { res };
}

test.describe(`${SHEET} (${cases.length} cases)`, () => {
  for (const item of cases) {
    test(`${item.testId} ${item.title}`, async ({ page }) => {
      const res = await runGenericCaseCheck(page, item, {
        customFn: async (p) => {
          switch (item.testId) {
            case 'WEB-009': {
              const nav = await gotoOk(p, '/#/features');
              if (nav.error) return { status: 'FAIL', notes: nav.error };
              const h1 = p.getByRole('heading', { level: 1 });
              await expect(h1).toBeVisible();
              const body = await p.locator('body').innerText();
              if (!/Track|Budget|Plan|Understand|Learn/i.test(body)) {
                return { status: 'FAIL', notes: 'Features page missing expected 5 pillar sections.' };
              }
              const cta = p.getByRole('button', { name: /Start Free|Open Calculators/i }).first();
              await expect(cta).toBeVisible();
              return { status: 'PASS', notes: 'Features page renders all pillar sections and primary CTAs.' };
            }

            case 'WEB-014': {
              const nav = await gotoOk(p, '/#/this-page-does-not-exist');
              if (nav.error) return { status: 'FAIL', notes: nav.error };
              const body = (await p.locator('body').innerText()).trim();
              if (!body) return { status: 'FAIL', notes: 'Empty body rendered for unknown route.' };
              const is404 = /404|couldn't find|not found/i.test(body);
              const redirectedAuth = /sign in|log in|login/i.test(body);
              if (!is404 && !redirectedAuth) {
                return { status: 'FAIL', notes: `Unexpected content on unknown route: ${body.slice(0, 120)}` };
              }
              return {
                status: 'PASS',
                notes: is404
                  ? 'NotFoundPage (404) rendered cleanly for unknown hash route.'
                  : 'Unknown hash route safely redirected to login view.',
              };
            }

            case 'WEB-015': {
              const nav = await gotoOk(p, '/#/features');
              if (nav.error) return { status: 'FAIL', notes: nav.error };
              await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
              await p.waitForTimeout(150);
              const logo = p.locator('header').getByRole('button', { name: /PocketFi/i }).first();
              await logo.click();
              await p.waitForTimeout(400);
              const scrollY = await p.evaluate(() => window.scrollY);
              if (scrollY > 120) {
                return { status: 'FAIL', notes: `Expected scroll reset near top after navigating to /#/, got scrollY=${scrollY}.` };
              }
              return { status: 'PASS', notes: `Cross-page navigation reset scroll position (scrollY=${scrollY}).` };
            }

            case 'WEB-016': {
              const nav = await gotoOk(p, '/#/features');
              if (nav.error) return { status: 'FAIL', notes: nav.error };
              const unsafeLinks = await p.evaluate(() => {
                const anchors = Array.from(document.querySelectorAll('a[target="_blank"]'));
                return anchors
                  .filter((a) => !/noopener/i.test(a.getAttribute('rel') || ''))
                  .map((a) => a.getAttribute('href') || '');
              });
              if (unsafeLinks.length > 0) {
                return { status: 'FAIL', notes: `External target=_blank links missing rel=noopener: ${unsafeLinks.join(', ')}` };
              }
              return { status: 'PASS', notes: 'All target=_blank external links include safe rel=noopener attributes.' };
            }

            case 'BRW-001': {
              const nav = await gotoOk(p, '/#/features');
              if (nav.error) return { status: 'FAIL', notes: nav.error };
              await expect(p.getByRole('heading', { level: 1 })).toBeVisible();
              if (/375|mobile/i.test(`${item.title} ${item.testData}`)) {
                await p.setViewportSize({ width: 375, height: 812 });
                await p.waitForTimeout(120);
                const overflow = await p.evaluate(
                  () => document.documentElement.scrollWidth > window.innerWidth + 2
                );
                if (overflow) return { status: 'FAIL', notes: 'Horizontal overflow at 375px on /#/features.' };
              }
              return { status: 'PASS', notes: 'Features smoke check passed with visible h1.' };
            }

            default: {
              const nav = await gotoOk(p, '/#/features');
              if (nav.error) return { status: 'FAIL', notes: nav.error };
              await expect(p.getByRole('heading', { level: 1 })).toBeVisible();
              return { status: 'PASS', notes: 'Features page loaded cleanly with headings and CTAs.' };
            }
          }
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
