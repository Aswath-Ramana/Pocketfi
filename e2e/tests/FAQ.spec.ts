import { test, expect, Page } from '@playwright/test';
import { getSheetCases, runGenericCaseCheck } from '../helpers/sheetRunner';
import type { ManifestCase } from '../../test/helpers/evidence';

const SHEET = 'FAQ';
const cases = getSheetCases(SHEET);

test.describe(`${SHEET} (${cases.length} cases)`, () => {
  for (const item of cases) {
    test(`${item.testId} ${item.title}`, async ({ page }) => {
      const res = await runGenericCaseCheck(page, item, {
        customFn: async (p: Page, tc: ManifestCase) => {
          await p.goto('/#/faq', { waitUntil: 'domcontentloaded', timeout: 20_000 });
          await expect(
            p.getByRole('heading', { name: /Frequently Asked Questions/i })
          ).toBeVisible({ timeout: 10_000 });

          const accordionButtons = p.locator('button[aria-expanded]');
          const totalButtons = await accordionButtons.count();
          if (totalButtons < 3) {
            return {
              status: 'FAIL',
              error: `Expected at least 3 FAQ accordion items, found ${totalButtons}.`,
            };
          }

          if (tc.testId === 'WEB-012') {
            // Check expected sections render
            const bodyText = await p.locator('body').innerText();
            for (const section of ['General', 'Accounts & data', 'Budgeting & planning', 'Arthur', 'Subscription']) {
              expect(bodyText).toContain(section);
            }

            // Expand 3 distinct closed accordion questions and verify panels appear & collapse cleanly
            let expandedCount = 0;
            const nav = p.locator('header, nav').first();
            const navBoxBefore = await nav.boundingBox().catch(() => null);

            for (let i = 0; i < totalButtons && expandedCount < 3; i++) {
              const btn = accordionButtons.nth(i);
              const isExpanded = await btn.getAttribute('aria-expanded');
              if (isExpanded === 'true') continue;

              const controlsId = await btn.getAttribute('aria-controls');
              await btn.click();
              await expect(btn).toHaveAttribute('aria-expanded', 'true');
              if (controlsId) {
                await expect(p.locator(`#${controlsId}`)).toBeVisible({ timeout: 3_000 });
              }
              // Collapse back to verify toggle works both ways
              await btn.click();
              await expect(btn).toHaveAttribute('aria-expanded', 'false');
              expandedCount++;
            }

            const navBoxAfter = await nav.boundingBox().catch(() => null);
            const navIntact = !navBoxBefore || !navBoxAfter || Math.abs(navBoxAfter.height - navBoxBefore.height) < 20;

            return {
              status: navIntact ? 'PASS' : 'FAIL',
              notes: `FAQ rendered ${totalButtons} accordion items across 5 sections; toggled ${expandedCount} questions open/closed. Nav stable: ${navIntact}.`,
              error: navIntact ? null : 'Navigation bar height shifted unexpectedly during FAQ accordion toggle.',
            };
          }

          // BRW-003: Browser smoke check for /faq
          const visibleRegionCount = await p.locator('[role="region"]').count();
          expect(visibleRegionCount).toBeGreaterThanOrEqual(1);
          return {
            status: 'PASS',
            notes: `FAQ smoke passed: ${totalButtons} accordion items rendered, ${visibleRegionCount} region panel(s) expanded by default.`,
          };
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
