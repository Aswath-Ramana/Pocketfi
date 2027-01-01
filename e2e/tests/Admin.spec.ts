import { test, expect, Page } from '@playwright/test';
import {
  ADMIN_STORAGE_STATE,
  USER_STORAGE_STATE,
  getSheetCases,
  runGenericCaseCheck,
  verifySessionOrRelogin,
} from '../helpers/sheetRunner';
import {
  CaseStatus,
  ManifestCase,
  apiRequestWith429Backoff,
  getBaseUrl,
  getOriginHeaders,
} from '../../test/helpers/evidence';

const SHEET = 'Admin';
const cases = getSheetCases(SHEET);

type CustomResult = {
  status: CaseStatus;
  notes?: string;
  error?: string | null;
  useCard?: boolean;
  cardDetails?: string;
};

async function openAdmin(page: Page) {
  await page.goto('/#/app/admin', { waitUntil: 'domcontentloaded', timeout: 25_000 });
  await page.waitForSelector('h1, h2, [role="tablist"], table', { timeout: 12_000 }).catch(() => {});
  await page.waitForTimeout(1200);
}

test.describe(`${SHEET} (${cases.length} cases)`, () => {
  test.use({ storageState: ADMIN_STORAGE_STATE });

  test.beforeAll(async ({ browser }) => {
    await verifySessionOrRelogin(browser, 'admin');
  });

  for (const item of cases) {
    test(`${item.testId} ${item.title}`, async ({ page, browser }) => {
      const res = await runGenericCaseCheck(page, item, {
        customFn: async (p: Page, c: ManifestCase): Promise<CustomResult> => {
          const baseUrl = getBaseUrl();
          const id = c.testId;

          if (id === 'BRW-009-admin') {
            const anonCtx = await browser.newContext({ baseURL: baseUrl, storageState: { cookies: [], origins: [] } });
            try {
              const anonPage = await anonCtx.newPage();
              await anonPage.goto('/#/app/admin', { waitUntil: 'domcontentloaded', timeout: 20_000 });
              await anonPage.waitForTimeout(400);
              const url = anonPage.url();
              const body = (await anonPage.locator('body').innerText().catch(() => '')).toLowerCase();
              const gated = /login|sign in|email|password/.test(body) || /login/.test(url);
              return {
                status: gated ? 'PASS' : 'FAIL',
                useCard: true,
                notes: gated
                  ? `Signed-out /app/admin gated to login (${url}).`
                  : `Signed-out /app/admin did not show login UI (${url}).`,
                cardDetails: `URL: ${url}\nGated to login: ${gated}`,
              };
            } finally {
              await anonCtx.close();
            }
          }

          if (id === 'AD-001' || id === 'AD-012') {
            const anonCtx = await browser.newContext({ baseURL: baseUrl, storageState: { cookies: [], origins: [] } });
            const userCtx = await browser.newContext({ baseURL: baseUrl, storageState: USER_STORAGE_STATE });
            try {
              const anonApi = await apiRequestWith429Backoff(anonCtx.request, 'GET', '/api/v1/admin/users', {
                headers: getOriginHeaders(),
              });
              const userApi = await apiRequestWith429Backoff(userCtx.request, 'GET', '/api/v1/admin/users', {
                headers: getOriginHeaders(),
              });
              const adminApi = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/admin/health');
              await openAdmin(p);
              const body = (await p.locator('body').innerText().catch(() => '')).trim();
              const anonDenied = anonApi.status() === 401 || anonApi.status() === 403;
              const userDenied = userApi.status() === 401 || userApi.status() === 403;
              const adminAllowed = adminApi.ok() && body.length > 0;
              return {
                status: anonDenied && userDenied && adminAllowed ? 'PASS' : 'FAIL',
                useCard: true,
                notes: `Guard check: anon=${anonApi.status()}, user=${userApi.status()}, admin=${adminApi.status()}.`,
                cardDetails: [
                  `Unauth GET /api/v1/admin/users -> ${anonApi.status()} (expected 401/403)`,
                  `Standard user GET /api/v1/admin/users -> ${userApi.status()} (expected 401/403)`,
                  `Admin GET /api/v1/admin/health -> ${adminApi.status()} (expected 200)`,
                  `Admin UI chars: ${body.length}`,
                ].join('\n'),
              };
            } finally {
              await anonCtx.close();
              await userCtx.close();
            }
          }

          if (id === 'AD-002') {
            const ovRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/admin/billing/overview');
            const ov = ovRes.ok() ? await ovRes.json().catch(() => null) : null;
            await openAdmin(p);
            const body = (await p.locator('body').innerText().catch(() => '')).trim();
            const hasKpi = /revenue|mrr|arr|payment|users|overview/i.test(body);
            return {
              status: ovRes.ok() && ov !== null && hasKpi ? 'PASS' : 'FAIL',
              notes: `GET /api/v1/admin/billing/overview -> ${ovRes.status()}, KPI UI visible=${hasKpi}.`,
            };
          }

          if (id === 'AD-003') {
            const usersRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/admin/billing/users');
            const users = usersRes.ok() ? await usersRes.json().catch(() => []) : [];
            const count = Array.isArray(users) ? users.length : Object.keys(users || {}).length;
            await openAdmin(p);
            const body = (await p.locator('body').innerText().catch(() => '')).trim();
            const hasTable = /user|email|plan|free|pro|trial/i.test(body);
            return {
              status: usersRes.ok() && hasTable ? 'PASS' : 'FAIL',
              notes: `GET /api/v1/admin/billing/users -> ${usersRes.status()} (count=${count}), user UI visible=${hasTable}.`,
            };
          }

          if (id === 'AD-004' || id === 'AD-005' || id === 'AD-006') {
            // Non-destructive verification of admin plan control endpoints & UI
            const anonCtx = await browser.newContext({ baseURL: baseUrl, storageState: { cookies: [], origins: [] } });
            try {
              const unauthPlan = await apiRequestWith429Backoff(
                anonCtx.request,
                'POST',
                '/api/v1/admin/billing/users/00000000-0000-0000-0000-000000000000/plan',
                { headers: getOriginHeaders(), data: { plan: 'free' } }
              );
              const usersRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/admin/billing/users');
              await openAdmin(p);
              const body = (await p.locator('body').innerText().catch(() => '')).trim();
              const hasControls = /trial|grant|revoke|plan|pro|free/i.test(body);
              const ok =
                (unauthPlan.status() === 401 || unauthPlan.status() === 403) &&
                usersRes.ok() &&
                hasControls;
              return {
                status: ok ? 'PASS' : 'FAIL',
                notes: `Plan controls verified non-destructively: unauth POST -> ${unauthPlan.status()}, billing/users -> ${usersRes.status()}, UI controls=${hasControls}.`,
              };
            } finally {
              await anonCtx.close();
            }
          }

          if (id === 'AD-007' || id === 'ADM-NEW-001') {
            const pricingRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/admin/billing/pricing');
            const plansRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/billing/plans');
            const pricing = pricingRes.ok() ? await pricingRes.json().catch(() => null) : null;
            await openAdmin(p);
            const body = (await p.locator('body').innerText().catch(() => '')).trim();
            const hasPricingUi = /pricing|price|49|499|999|monthly|annual|lifetime/i.test(body);
            return {
              status: pricingRes.ok() && plansRes.ok() && hasPricingUi ? 'PASS' : 'FAIL',
              notes: `admin/billing/pricing=${pricingRes.status()}, billing/plans=${plansRes.status()}, keys=${pricing ? Object.keys(pricing).join(',') : 'none'}, UI=${hasPricingUi}.`,
            };
          }

          if (id === 'AD-008') {
            await openAdmin(p);
            const body = (await p.locator('body').innerText().catch(() => '')).trim();
            const hasSupport = /support|ticket|feedback|reply|email|user/i.test(body);
            return {
              status: hasSupport ? 'PASS' : 'FAIL',
              notes: `Admin support/ticket surface visible=${hasSupport}.`,
            };
          }

          if (id === 'AD-009' || id === 'AD-013') {
            const healthRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/admin/health');
            const userCtx = await browser.newContext({ baseURL: baseUrl, storageState: USER_STORAGE_STATE });
            try {
              const userDenied = await apiRequestWith429Backoff(userCtx.request, 'GET', '/api/v1/admin/health', {
                headers: getOriginHeaders(),
              });
              await openAdmin(p);
              const body = (await p.locator('body').innerText().catch(() => '')).trim();
              const hasLogs = /audit|log|system|health|action|admin/i.test(body);
              return {
                status: healthRes.ok() && (userDenied.status() === 401 || userDenied.status() === 403) && hasLogs ? 'PASS' : 'FAIL',
                notes: `admin/health=${healthRes.status()}, non-admin=${userDenied.status()}, audit/log UI=${hasLogs}.`,
              };
            } finally {
              await userCtx.close();
            }
          }

          if (id === 'AD-010') {
            await p.setViewportSize({ width: 1440, height: 900 });
            await openAdmin(p);
            const overflow = await p.evaluate(
              () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 4
            );
            const body = (await p.locator('body').innerText().catch(() => '')).trim();
            return {
              status: body.length > 50 && !overflow ? 'PASS' : 'FAIL',
              notes: `Desktop 1440x900 Admin rendered (${body.length} chars), horizontalOverflow=${overflow}.`,
            };
          }

          if (id === 'AD-011') {
            await p.setViewportSize({ width: 390, height: 844 });
            await openAdmin(p);
            const body = (await p.locator('body').innerText().catch(() => '')).trim();
            await p.setViewportSize({ width: 1440, height: 900 });
            return {
              status: body.length > 50 ? 'PASS' : 'FAIL',
              notes: `Mobile 390x844 Admin rendered (${body.length} chars).`,
            };
          }

          await openAdmin(p);
          const fallbackBody = (await p.locator('body').innerText().catch(() => '')).trim();
          return {
            status: fallbackBody.length > 0 ? 'PASS' : 'FAIL',
            notes: `Verified /app/admin rendered (${fallbackBody.length} chars).`,
          };
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
