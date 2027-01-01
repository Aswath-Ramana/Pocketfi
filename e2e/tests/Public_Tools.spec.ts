import { test, expect, Page } from '@playwright/test';
import { getSheetCases, runGenericCaseCheck } from '../helpers/sheetRunner';
import { apiRequestWith429Backoff, type ManifestCase } from '../../test/helpers/evidence';

const SHEET = 'Public_Tools';
const cases = getSheetCases(SHEET);

const ALL_TOOL_SLUGS = [
  { slug: 'sip-calculator', heading: /SIP Return Calculator/i },
  { slug: 'step-up-sip-calculator', heading: /Step-Up SIP Calculator/i },
  { slug: 'emi-calculator', heading: /Loan EMI Calculator/i },
  { slug: 'fire-calculator', heading: /FIRE Number Calculator/i },
  { slug: 'retirement-calculator', heading: /Retirement Corpus Calculator/i },
  { slug: 'goal-calculator', heading: /Financial Goal Calculator/i },
  { slug: 'emergency-fund-calculator', heading: /Emergency Fund Calculator/i },
  { slug: 'asset-allocation-calculator', heading: /Asset Allocation Calculator/i },
  { slug: 'net-worth-calculator', heading: /Net Worth Calculator/i },
  { slug: 'financial-health-check', heading: /Financial Health Check/i },
];

async function readPrimaryMetric(page: Page): Promise<string> {
  const metric = page.locator('.font-mono.tabular-nums.text-2xl, .font-mono.tabular-nums.text-3xl').first();
  await expect(metric).toBeVisible({ timeout: 10_000 });
  return (await metric.innerText()).trim();
}

test.describe(`${SHEET} (${cases.length} cases)`, () => {
  for (const item of cases) {
    test(`${item.testId} ${item.title}`, async ({ page, request }) => {
      const res = await runGenericCaseCheck(page, item, {
        customFn: async (p: Page, tc: ManifestCase) => {
          switch (tc.testId) {
            case 'CALC-001': {
              await p.goto('/#/tools', { waitUntil: 'domcontentloaded', timeout: 20_000 });
              await expect(p.getByRole('heading', { name: /Financial Calculators/i })).toBeVisible({ timeout: 10_000 });

              const launchBtns = p.getByRole('button', { name: /^Launch /i });
              const count = await launchBtns.count();
              expect(count).toBe(10);

              // Check optional search/filter controls if present
              const searchInput = p.locator('input[type="search"], input[placeholder*="search" i]').first();
              const hasSearch = await searchInput.isVisible().catch(() => false);
              if (hasSearch) {
                await searchInput.fill('FIRE');
                await p.waitForTimeout(200);
              }

              // Deep link via Launch FIRE button
              await p.getByRole('button', { name: /Launch FIRE/i }).click();
              await expect(p.getByRole('heading', { name: /FIRE Number Calculator/i })).toBeVisible({ timeout: 10_000 });

              return {
                status: 'PASS',
                notes: `Tools Hub rendered all ${count} calculator cards and deep-linked to /tools/fire-calculator. Search input present: ${hasSearch}.`,
              };
            }

            case 'CALC-002': {
              await p.goto('/#/tools/fire-calculator', { waitUntil: 'domcontentloaded', timeout: 20_000 });
              await expect(p.getByRole('heading', { name: /FIRE Number Calculator/i })).toBeVisible({ timeout: 10_000 });
              await expect(p.getByText(/FIRE Number \(3\.5% SWR\)/i)).toBeVisible();

              const initialValue = await readPrimaryMetric(p);
              const inputs = p.locator('input[type="number"]');
              // Inputs order for FIRE: Current Age (0), Retire Age (1), Monthly Expenses Today (2), Current Corpus (3), Return (4), Inflation (5)
              await inputs.nth(0).fill('28');
              await inputs.nth(1).fill('45');
              await inputs.nth(2).fill('60000');
              await p.waitForTimeout(250);

              const updatedValue = await readPrimaryMetric(p);
              expect(updatedValue).toContain('₹');
              expect(updatedValue).not.toBe(initialValue);

              return {
                status: 'PASS',
                notes: `FIRE calculator reacted to inputs (age 28, retire 45, ₹60,000/mo): ${initialValue} → ${updatedValue}.`,
              };
            }

            case 'CALC-003': {
              await p.goto('/#/tools/step-up-sip-calculator', { waitUntil: 'domcontentloaded', timeout: 20_000 });
              await expect(p.getByRole('heading', { name: /Step-Up SIP Calculator/i }).first()).toBeVisible({ timeout: 10_000 });
              await expect(p.getByText(/Step-Up Corpus/i).first()).toBeVisible();

              const initialValue = await readPrimaryMetric(p);
              const inputs = p.locator('input[type="number"]');
              // Step-Up SIP inputs: Monthly SIP (0), Expected Return (1), Duration (2), Annual Step-Up (3)
              await inputs.nth(0).fill('15000');
              await inputs.nth(1).fill('12');
              await inputs.nth(2).fill('15');
              await inputs.nth(3).fill('10');
              await p.waitForTimeout(250);

              const updatedValue = await readPrimaryMetric(p);
              expect(updatedValue).toContain('₹');
              expect(updatedValue).not.toBe(initialValue);
              await expect(p.getByText(/Total Invested/i)).toBeVisible();
              await expect(p.getByText(/Est\. Wealth Gain/i)).toBeVisible();

              return {
                status: 'PASS',
                notes: `Step-Up SIP calculator updated reactively (₹15,000/mo, 12%, 15 yrs, 10% step-up): ${initialValue} → ${updatedValue}.`,
              };
            }

            case 'CALC-004': {
              await p.goto('/#/tools/financial-health-check', { waitUntil: 'domcontentloaded', timeout: 20_000 });
              await expect(p.getByRole('heading', { name: /Financial Health Check/i }).first()).toBeVisible({ timeout: 10_000 });

              const initialStatus = await readPrimaryMetric(p);
              await expect(p.getByText(/Savings Rate/i).first()).toBeVisible();
              await expect(p.getByText(/EMI-to-Income/i)).toBeVisible();
              await expect(p.getByText(/Debt-to-Asset/i)).toBeVisible();

              const inputs = p.locator('input[type="number"]');
              // Health Check inputs: Monthly Net Income (0), Monthly Core Expenses (1), Monthly EMIs (2)
              await inputs.nth(0).fill('100000');
              await inputs.nth(1).fill('92000');
              await inputs.nth(2).fill('40000');
              await p.waitForTimeout(250);

              const updatedStatus = await readPrimaryMetric(p);
              expect(updatedStatus).toMatch(/Strong|Moderate|Needs focus/i);

              return {
                status: 'PASS',
                notes: `Financial Health Check rendered ratios and status updated: "${initialStatus}" → "${updatedStatus}".`,
              };
            }

            case 'CALC-005': {
              const sipRes = await apiRequestWith429Backoff(request, 'POST', '/api/v1/public/calculators/sip', {
                data: { monthly_investment: 15000, expected_return_rate: 12, investment_years: 15, step_up_rate_pct: 0 },
              });
              const fireRes = await apiRequestWith429Backoff(request, 'POST', '/api/v1/public/calculators/fire', {
                data: { monthly_expenses: 60000, current_age: 28, retire_age: 45, inflation: 6, swr: 0.035 },
              });
              const ok = sipRes.ok() && fireRes.ok();
              const details = `POST /api/v1/public/calculators/sip -> HTTP ${sipRes.status()}\nPOST /api/v1/public/calculators/fire -> HTTP ${fireRes.status()}`;
              return {
                status: ok ? 'PASS' : 'FAIL',
                useCard: true,
                cardDetails: details,
                notes: details.replace('\n', ' | '),
                error: ok ? null : `Public calculators API returned non-200 status (${sipRes.status()}, ${fireRes.status()}).`,
              };
            }

            case 'CALC-006': {
              await p.goto('/#/tools/fire-calculator', { waitUntil: 'domcontentloaded', timeout: 20_000 });
              await expect(p.getByRole('heading', { name: /FIRE Number Calculator/i })).toBeVisible({ timeout: 10_000 });

              // Interact with calculator, then click Save-plan CTA
              const expensesInput = p.locator('input[type="number"]').nth(2);
              await expensesInput.fill('75000');
              await p.waitForTimeout(200);

              const ctaBtn = p.getByRole('button', { name: /Start Free/i }).first();
              await expect(ctaBtn).toBeVisible();
              await ctaBtn.click();
              await expect(p).toHaveURL(/\/app\/signup/i, { timeout: 10_000 });

              return {
                status: 'PASS',
                notes: 'Save-plan CTA ("Start Free") navigated from /tools/fire-calculator to /app/signup cleanly.',
              };
            }

            case 'BRW-004': {
              await p.goto('/#/tools', { waitUntil: 'domcontentloaded', timeout: 20_000 });
              await expect(p.getByRole('heading', { name: /Financial Calculators/i })).toBeVisible({ timeout: 10_000 });
              const count = await p.getByRole('button', { name: /^Launch /i }).count();
              expect(count).toBe(10);
              return {
                status: 'PASS',
                notes: `Calculator hub smoke passed (${count} calculator cards rendered).`,
              };
            }

            case 'BRW-005': {
              await p.goto('/#/tools/fire-calculator', { waitUntil: 'domcontentloaded', timeout: 20_000 });
              await expect(p.getByRole('heading', { name: /FIRE Number Calculator/i })).toBeVisible({ timeout: 10_000 });
              const metric = await readPrimaryMetric(p);
              expect(metric).toContain('₹');
              return {
                status: 'PASS',
                notes: `FIRE calculator smoke passed (metric: ${metric}).`,
              };
            }

            case 'BRW-006': {
              await p.goto('/#/tools/sip-calculator', { waitUntil: 'domcontentloaded', timeout: 20_000 });
              await expect(p.getByRole('heading', { name: /SIP Return Calculator/i })).toBeVisible({ timeout: 10_000 });
              const metric = await readPrimaryMetric(p);
              expect(metric).toContain('₹');
              return {
                status: 'PASS',
                notes: `SIP calculator smoke passed (metric: ${metric}).`,
              };
            }

            case 'BRW-007': {
              await p.goto('/#/tools/emi-calculator', { waitUntil: 'domcontentloaded', timeout: 20_000 });
              await expect(p.getByRole('heading', { name: /Loan EMI Calculator/i })).toBeVisible({ timeout: 10_000 });
              const metric = await readPrimaryMetric(p);
              expect(metric).toContain('₹');
              return {
                status: 'PASS',
                notes: `EMI calculator smoke passed (metric: ${metric}).`,
              };
            }

            case 'TOOL-NEW-001': {
              const verified: string[] = [];
              const failed: string[] = [];
              for (const tool of ALL_TOOL_SLUGS) {
                try {
                  await p.goto(`/#/tools/${tool.slug}`, { waitUntil: 'domcontentloaded', timeout: 15_000 });
                  await expect(p.getByRole('heading', { name: tool.heading }).first()).toBeVisible({ timeout: 8_000 });
                  await expect(p.getByRole('button', { name: /Back to all calculators/i }).first()).toBeVisible({ timeout: 3_000 });
                  verified.push(tool.slug);
                } catch {
                  failed.push(tool.slug);
                }
              }
              return {
                status: failed.length === 0 ? 'PASS' : 'FAIL',
                notes: `Verified ${verified.length}/${ALL_TOOL_SLUGS.length} calculator slugs directly via URL.`,
                error: failed.length ? `Failed calculator slugs: ${failed.join(', ')}` : null,
              };
            }

            default:
              return {
                status: 'FAIL',
                error: `Unhandled Public_Tools test case: ${tc.testId}`,
              };
          }
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
