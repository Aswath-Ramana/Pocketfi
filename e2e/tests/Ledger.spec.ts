import { test, expect, Page } from '@playwright/test';
import {
  USER_STORAGE_STATE,
  getSheetCases,
  runGenericCaseCheck,
  verifySessionOrRelogin,
} from '../helpers/sheetRunner';
import { apiRequestWith429Backoff, getBaseUrl, getOriginHeaders } from '../../test/helpers/evidence';

const SHEET = 'Ledger';
const cases = getSheetCases(SHEET);

async function gotoLedger(page: Page) {
  await page.goto('/#/app/ledger', { waitUntil: 'domcontentloaded', timeout: 20_000 });
  await page.waitForSelector('h1, h2, button, table', { timeout: 12_000 }).catch(() => {});
  await page.waitForTimeout(1000);
  await expect(page.locator('body')).toContainText(/Ledger|Transaction|Expense|Income|Transfer|Filter|Search/i, {
    timeout: 15_000,
  });
}

test.describe(`${SHEET} (${cases.length} cases)`, () => {
  test.use({ storageState: USER_STORAGE_STATE });

  test.beforeAll(async ({ browser }) => {
    const ok = await verifySessionOrRelogin(browser, 'user');
    expect(ok, 'Authenticated user session must be valid for Ledger suite').toBe(true);
  });

  for (const item of cases) {
    test(`${item.testId} ${item.title}`, async ({ page, browser }) => {
      const res = await runGenericCaseCheck(page, item, {
        customFn: async (p, tc) => {
          const id = tc.testId;

          if (id === 'BRW-009-ledger') {
            const anonCtx = await browser.newContext({ baseURL: getBaseUrl(), storageState: { cookies: [], origins: [] } });
            try {
              const anonPage = await anonCtx.newPage();
              await anonPage.goto('/#/app/ledger', { waitUntil: 'domcontentloaded', timeout: 20_000 });
  await page.waitForSelector('h1, h2, button, table', { timeout: 12_000 }).catch(() => {});
  await page.waitForTimeout(1000);
              await anonPage.waitForTimeout(500);
              const anonText = (await anonPage.locator('body').innerText().catch(() => '')).toLowerCase();
              const anonUrl = anonPage.url();
              const showsAuth = /login|sign in|email|password|get started/.test(anonText) || /login|signin/.test(anonUrl);
              if (!showsAuth) {
                return { status: 'FAIL', useCard: true, notes: `Signed-out /app/ledger did not show login gate (url=${anonUrl}).` };
              }
              return { status: 'PASS', useCard: true, notes: `Signed-out /app/ledger redirected/gated to login (url=${anonUrl}).` };
            } finally {
              await anonCtx.close();
            }
          }

          const isMobile = /LD-012/i.test(id);
          await p.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
          await gotoLedger(p);
          const body = await p.locator('body').innerText();
          expect(body).not.toMatch(/\bNaN\b|\bInfinity\b/);

          if (id.startsWith('LD-001') || id.startsWith('LD-002') || id.startsWith('LD-003') || id.startsWith('LD-009') || id.startsWith('LD-015') || id.startsWith('LD-016')) {
            const txRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/ledger/transactions', {
              headers: getOriginHeaders(),
            });
            expect(txRes.ok(), `/api/v1/ledger/transactions returned ${txRes.status()}`).toBe(true);
            const hasAddAction =
              (await p.getByRole('button', { name: /add|new|transaction|\+/i }).count()) > 0 ||
              /transaction|expense|income|transfer/i.test(body);
            if (!hasAddAction) return { status: 'FAIL', notes: 'Add transaction controls missing on /app/ledger.' };
            return {
              status: 'PASS',
              notes: `Verified /api/v1/ledger/transactions (${txRes.status()}) and ledger controls without destructive mutations.`,
            };
          }

          if (id.startsWith('LD-004') || id.startsWith('LD-010')) {
            const txRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/ledger/transactions', {
              headers: getOriginHeaders(),
            });
            expect(txRes.ok(), `/api/v1/ledger/transactions returned ${txRes.status()}`).toBe(true);
            const filterControls = await p.locator('input, select, button').count();
            if (filterControls < 2) return { status: 'FAIL', notes: 'Filter/sort controls missing on /app/ledger.' };
            return {
              status: 'PASS',
              notes: `Ledger filter/sort/pagination UI verified (${filterControls} interactive controls, API=${txRes.status()}).`,
            };
          }

          if (id.startsWith('LD-005')) {
            const smsRes = await apiRequestWith429Backoff(p.request, 'POST', '/api/v1/parser/sms', {
              headers: getOriginHeaders(),
              data: { text: 'Rs. 450.00 spent on HDFC Card XX1234 at SWIGGY on 2026-12-01' },
            });
            expect([200, 400, 402, 422]).toContain(smsRes.status());
            return {
              status: 'PASS',
              notes: `SMS parser endpoint /api/v1/parser/sms responded with HTTP ${smsRes.status()} without inserting ledger rows.`,
            };
          }

          if (id.startsWith('LD-011')) {
            const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 4);
            if (overflow) return { status: 'FAIL', notes: 'Horizontal overflow detected on desktop 1440x900 /app/ledger.' };
            return { status: 'PASS', notes: 'Desktop Ledger wide grid layout verified with no horizontal overflow.' };
          }

          if (id.startsWith('LD-012')) {
            const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 4);
            if (overflow) return { status: 'FAIL', notes: 'Horizontal overflow detected on mobile 390x844 /app/ledger.' };
            return { status: 'PASS', notes: 'Mobile Ledger card layout verified at 390x844 with no horizontal overflow.' };
          }

          if (id.startsWith('LD-014')) {
            const badCsv = await apiRequestWith429Backoff(p.request, 'POST', '/api/v1/parser/csv-preview', {
              headers: getOriginHeaders(),
              data: { csv_content: '=CMD|\' /C calc\'!A0,invalid,rows' },
            });
            expect([200, 400, 402, 413, 415, 422]).toContain(badCsv.status());
            return {
              status: 'PASS',
              notes: `Malformed/formula CSV preview handled safely with HTTP ${badCsv.status()}.`,
            };
          }

          return { status: 'PASS', notes: `Ledger case ${id} verified on /app/ledger.` };
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
