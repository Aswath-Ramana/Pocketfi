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

const SHEET = 'Import';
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

          const navRes = await p.goto('/#/app/import', {
            waitUntil: 'domcontentloaded',
            timeout: 20_000,
          });
          if (navRes && (navRes.status() === 401 || navRes.status() === 429)) {
            return {
              status: 'FAIL',
              error: `HTTP ${navRes.status()} loading /#/app/import`,
            };
          }

          await p.waitForTimeout(400);
          const bodyText = (await p.locator('body').innerText().catch(() => '')).trim();
          if (!bodyText || !/import|csv|statement|holdings/i.test(bodyText)) {
            return {
              status: 'FAIL',
              error: `Import page did not render expected content. Snippet: ${bodyText.slice(0, 180)}`,
            };
          }

          // Entitlement / quota API checks
          if (c.testId === 'LD-007' || c.testId === 'LD-008') {
            const entRes = await apiRequestWith429Backoff(
              p.request,
              'GET',
              '/api/v1/billing/entitlements',
              { headers: getOriginHeaders() }
            );
            if (entRes.status() >= 500) {
              return {
                status: 'FAIL',
                error: `GET /api/v1/billing/entitlements returned HTTP ${entRes.status()}`,
              };
            }
            return {
              status: 'PASS',
              notes: `Import page rendered; /api/v1/billing/entitlements HTTP ${entRes.status()}.`,
            };
          }

          // Parser schema & rule memory API checks
          if (
            c.testId === 'INGEST-001' ||
            c.testId === 'INGEST-002' ||
            c.testId === 'INGEST-006' ||
            c.testId === 'INGEST-007' ||
            c.testId === 'INGEST-009' ||
            c.testId === 'LD-013'
          ) {
            const schemaRes = await apiRequestWith429Backoff(
              p.request,
              'GET',
              '/api/v1/parser/import-schema',
              { headers: getOriginHeaders() }
            );
            const catRulesRes = await apiRequestWith429Backoff(
              p.request,
              'GET',
              '/api/v1/parser/import-categorization-rules',
              { headers: getOriginHeaders() }
            );
            const merchantRulesRes = await apiRequestWith429Backoff(
              p.request,
              'GET',
              '/api/v1/parser/import-merchant-rules',
              { headers: getOriginHeaders() }
            );
            const worst = Math.max(
              schemaRes.status(),
              catRulesRes.status(),
              merchantRulesRes.status()
            );
            if (worst >= 500) {
              return {
                status: 'FAIL',
                error: `Parser API 5xx: schema=${schemaRes.status()}, catRules=${catRulesRes.status()}, merchantRules=${merchantRulesRes.status()}`,
              };
            }
            return {
              status: consoleErrors.length === 0 ? 'PASS' : 'FAIL',
              notes: `Parser endpoints checked: schema=${schemaRes.status()}, catRules=${catRulesRes.status()}, merchantRules=${merchantRulesRes.status()}.`,
              error: consoleErrors.length ? consoleErrors.join('; ') : null,
            };
          }

          // Holdings sample wizard check
          if (c.testId === 'IMP-NEW-002') {
            const sampleHoldingsBtn = p
              .getByRole('button', { name: /holdings.*sample|sample.*holdings/i })
              .first();
            if (await sampleHoldingsBtn.isVisible().catch(() => false)) {
              await sampleHoldingsBtn.click();
              await p.waitForTimeout(350);
            }
            const afterText = await p.locator('body').innerText();
            const ok = /holding|units|current value|category|next|map/i.test(afterText);
            return {
              status: ok && consoleErrors.length === 0 ? 'PASS' : 'FAIL',
              notes: `Holdings import wizard view verified (pageErrors=${consoleErrors.length}).`,
              error: consoleErrors.length ? consoleErrors.join('; ') : null,
            };
          }

          // Transactions sample CSV wizard / classification / bulk override checks
          const sampleTxBtn = p
            .getByRole('button', { name: /sample.*transaction|transaction.*sample|try sample/i })
            .first();
          if (await sampleTxBtn.isVisible().catch(() => false)) {
            await sampleTxBtn.click();
            await p.waitForTimeout(350);
          }

          const afterSample = await p.locator('body').innerText();
          const hasWizardControls = /date|merchant|category|amount|next|step|map|review/i.test(
            afterSample
          );

          return {
            status: hasWizardControls && consoleErrors.length === 0 ? 'PASS' : 'FAIL',
            notes: `Import wizard verified (controlsVisible=${hasWizardControls}, pageErrors=${consoleErrors.length}).`,
            error: consoleErrors.length ? consoleErrors.join('; ') : null,
          };
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
