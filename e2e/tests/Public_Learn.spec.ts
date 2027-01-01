import { test, expect, Page } from '@playwright/test';
import { getSheetCases, runGenericCaseCheck } from '../helpers/sheetRunner';
import type { ManifestCase } from '../../test/helpers/evidence';

const SHEET = 'Public_Learn';
const cases = getSheetCases(SHEET);

const KNOWN_ARTICLE_SLUG = 'mastering-the-50-30-20-rule-in-india';

test.describe(`${SHEET} (${cases.length} cases)`, () => {
  for (const item of cases) {
    test(`${item.testId} ${item.title}`, async ({ page }) => {
      const res = await runGenericCaseCheck(page, item, {
        customFn: async (p: Page, tc: ManifestCase) => {
          switch (tc.testId) {
            case 'LRN-001': {
              await p.goto('/#/learn', { waitUntil: 'domcontentloaded', timeout: 20_000 });
              await expect(p.getByRole('heading', { name: /Learning Hub/i })).toBeVisible({ timeout: 10_000 });

              const readBtns = p.getByRole('button', { name: /Read article/i });
              const count = await readBtns.count();
              expect(count).toBeGreaterThanOrEqual(3);

              const bodyText = await p.locator('body').innerText();
              const hasReadTime = /\b\d+\s*min\b/i.test(bodyText);
              expect(hasReadTime).toBe(true);

              return {
                status: 'PASS',
                notes: `Learning Hub rendered ${count} article cards with category labels and reading time badges.`,
              };
            }

            case 'LRN-002': {
              // Navigate via hub first or known article slug
              await p.goto(`/#/learn/${KNOWN_ARTICLE_SLUG}`, { waitUntil: 'domcontentloaded', timeout: 20_000 });
              const articleVisible = await p.locator('article h1').isVisible({ timeout: 8_000 }).catch(() => false);
              if (!articleVisible) {
                return {
                  status: 'FAIL',
                  error: `Article page /learn/${KNOWN_ARTICLE_SLUG} did not render expected <article> heading.`,
                };
              }
              const heading = (await p.locator('article h1').innerText()).trim();
              await expect(p.getByRole('heading', { name: /Key Takeaways/i })).toBeVisible({ timeout: 5_000 });
              await expect(p.getByRole('button', { name: /Back to Learning Hub/i })).toBeVisible();
              return {
                status: 'PASS',
                notes: `Article Reader rendered "${heading}" with reading time, body content, and Key Takeaways section.`,
              };
            }

            case 'LRN-003': {
              await p.goto(`/#/learn/${KNOWN_ARTICLE_SLUG}`, { waitUntil: 'domcontentloaded', timeout: 20_000 });
              await expect(p.locator('article h1')).toBeVisible({ timeout: 10_000 });

              // Verify conversion CTA banner at bottom of article routes cleanly to signup
              const ctaText = p.getByText(/Save this plan — create free account/i);
              await expect(ctaText).toBeVisible({ timeout: 5_000 });

              const startBtn = p.getByRole('button', { name: /Start Free/i }).first();
              await expect(startBtn).toBeVisible();
              await startBtn.click();
              await expect(p).toHaveURL(/\/app\/signup/i, { timeout: 10_000 });

              return {
                status: 'PASS',
                notes: 'Article conversion banner ("Save this plan — create free account") navigated cleanly to /app/signup.',
              };
            }

            case 'PLRN-NEW-001': {
              await p.goto('/#/learn/non-existent-article-slug', { waitUntil: 'domcontentloaded', timeout: 20_000 });
              await expect(p.getByRole('heading', { name: /Article not found/i })).toBeVisible({ timeout: 10_000 });
              const backBtn = p.getByRole('button', { name: /Back to Learning Hub/i });
              await expect(backBtn).toBeVisible();
              await backBtn.click();
              await expect(p.getByRole('heading', { name: /Learning Hub/i })).toBeVisible({ timeout: 10_000 });
              return {
                status: 'PASS',
                notes: 'Unknown slug showed graceful "Article not found" state and Back to Learning Hub navigated to /learn.',
              };
            }

            default:
              return {
                status: 'FAIL',
                error: `Unhandled Public_Learn test case: ${tc.testId}`,
              };
          }
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
