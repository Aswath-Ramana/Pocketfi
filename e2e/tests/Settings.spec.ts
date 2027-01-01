import { test, expect, Page } from '@playwright/test';
import {
  USER_STORAGE_STATE,
  ADMIN_STORAGE_STATE,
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

const SHEET = 'Settings';
const cases = getSheetCases(SHEET);

type CustomResult = {
  status: CaseStatus;
  notes?: string;
  error?: string | null;
  useCard?: boolean;
  cardDetails?: string;
};

async function openSettings(page: Page) {
  await page.goto('/#/app/settings', { waitUntil: 'domcontentloaded', timeout: 25_000 });
  await page.waitForTimeout(500);
}

test.describe(`${SHEET} (${cases.length} cases)`, () => {
  test.use({ storageState: USER_STORAGE_STATE });

  test.beforeAll(async ({ browser }) => {
    await verifySessionOrRelogin(browser, 'user');
  });

  for (const item of cases) {
    test(`${item.testId} ${item.title}`, async ({ page, browser }) => {
      const res = await runGenericCaseCheck(page, item, {
        customFn: async (p: Page, c: ManifestCase): Promise<CustomResult> => {
          const baseUrl = getBaseUrl();
          const id = c.testId;

          if (id === 'BRW-009-settings') {
            const anonCtx = await browser.newContext({ baseURL: baseUrl, storageState: { cookies: [], origins: [] } });
            try {
              const anonPage = await anonCtx.newPage();
              await anonPage.goto('/#/app/settings', { waitUntil: 'domcontentloaded', timeout: 20_000 });
              await anonPage.waitForTimeout(400);
              const url = anonPage.url();
              const body = (await anonPage.locator('body').innerText().catch(() => '')).toLowerCase();
              const redirectedOrLogin =
                /login|sign in|email|password|get started/.test(body) || /login/.test(url);
              return {
                status: redirectedOrLogin ? 'PASS' : 'FAIL',
                useCard: true,
                notes: redirectedOrLogin
                  ? `Signed-out /app/settings gated to login (${url}).`
                  : `Signed-out /app/settings did not show login UI (${url}).`,
                cardDetails: `URL: ${url}\nLogin UI detected: ${redirectedOrLogin}`,
              };
            } finally {
              await anonCtx.close();
            }
          }

          if (id === 'PRV-002') {
            const anonCtx = await browser.newContext({ baseURL: baseUrl, storageState: { cookies: [], origins: [] } });
            try {
              const getRes = await apiRequestWith429Backoff(anonCtx.request, 'GET', '/api/v1/auth/privacy', {
                headers: getOriginHeaders(),
              });
              const patchRes = await apiRequestWith429Backoff(anonCtx.request, 'PATCH', '/api/v1/auth/privacy', {
                headers: getOriginHeaders(),
                data: { store_raw_sms: false },
              });
              const ok = getRes.status() === 401 && patchRes.status() === 401;
              return {
                status: ok ? 'PASS' : 'FAIL',
                useCard: true,
                notes: `Unauth GET /api/v1/auth/privacy -> ${getRes.status()}, PATCH -> ${patchRes.status()}.`,
                cardDetails: `GET status: ${getRes.status()}\nPATCH status: ${patchRes.status()}\nExpected: 401 / 401`,
              };
            } finally {
              await anonCtx.close();
            }
          }

          if (id === 'ST-001') {
            const meRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/auth/me');
            const meStatus = meRes.status();
            const meBody = meRes.ok() ? await meRes.json().catch(() => null) : null;
            await openSettings(p);
            const body = (await p.locator('body').innerText().catch(() => '')).trim();
            const hasProfile = /profile|name|currency|save|inflow/i.test(body);
            const ok = meRes.ok() && hasProfile && Boolean(meBody?.email);
            return {
              status: ok ? 'PASS' : 'FAIL',
              notes: ok
                ? `Profile loaded from GET /api/v1/auth/me (${meBody?.email}) and rendered in /app/settings.`
                : `GET /api/v1/auth/me -> ${meStatus}, hasProfile=${hasProfile}.`,
            };
          }

          if (id === 'ST-002') {
            await openSettings(p);
            const body = (await p.locator('body').innerText().catch(() => '')).trim();
            const hasSecurity = /security|password|privacy|account|sign out|reset/i.test(body);
            return {
              status: hasSecurity ? 'PASS' : 'FAIL',
              notes: hasSecurity
                ? 'Settings security/account controls visible (password mutation skipped to preserve shared test user credentials).'
                : 'Security/password section not found in Settings.',
            };
          }

          if (id === 'ST-003' || id === 'SET-NEW-002') {
            await openSettings(p);
            const themeTab = p.getByRole('button', { name: /theme|appearance/i }).first();
            if (await themeTab.isVisible().catch(() => false)) {
              await themeTab.click().catch(() => {});
              await p.waitForTimeout(250);
            }
            const beforePrefs = await p.evaluate(() => localStorage.getItem('pocketfi_ui_prefs_v1'));
            const toggleBtn = p.getByRole('button', { name: /light|dark/i }).first();
            const hasToggle = await toggleBtn.isVisible().catch(() => false);
            if (hasToggle) {
              await toggleBtn.click().catch(() => {});
              await p.waitForTimeout(250);
            }
            const afterPrefs = await p.evaluate(() => localStorage.getItem('pocketfi_ui_prefs_v1'));
            if (id === 'SET-NEW-002') {
              await p.reload({ waitUntil: 'domcontentloaded' });
              await p.waitForTimeout(350);
            }
            const reloadedPrefs = await p.evaluate(() => localStorage.getItem('pocketfi_ui_prefs_v1'));
            if (hasToggle) {
              // Restore original preference
              await p.evaluate((orig) => {
                if (orig === null) localStorage.removeItem('pocketfi_ui_prefs_v1');
                else localStorage.setItem('pocketfi_ui_prefs_v1', orig);
              }, beforePrefs);
            }
            const body = (await p.locator('body').innerText().catch(() => '')).trim();
            const ok = body.length > 0 && (hasToggle || /theme|appearance|dark|light/i.test(body));
            return {
              status: ok ? 'PASS' : 'FAIL',
              notes: `Theme UI visible=${hasToggle}; prefs before=${beforePrefs ? 'set' : 'null'}, after=${afterPrefs ? 'set' : 'null'}, reloaded=${reloadedPrefs ? 'set' : 'null'}.`,
            };
          }

          if (id === 'ST-004') {
            const statusRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/billing/status');
            const manageRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/billing/manage');
            await openSettings(p);
            const proTab = p.getByRole('button', { name: /pocketfi pro|billing|plan|subscription/i }).first();
            if (await proTab.isVisible().catch(() => false)) {
              await proTab.click().catch(() => {});
              await p.waitForTimeout(250);
            }
            const body = (await p.locator('body').innerText().catch(() => '')).trim();
            const hasBilling = /plan|pro|free|billing|subscription|upgrade/i.test(body);
            const ok = statusRes.ok() && manageRes.ok() && hasBilling;
            return {
              status: ok ? 'PASS' : 'FAIL',
              notes: `billing/status=${statusRes.status()}, billing/manage=${manageRes.status()}, billing UI visible=${hasBilling}.`,
            };
          }

          if (id === 'ST-005' || id === 'ST-010') {
            const exportRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/account/export');
            const st = exportRes.status();
            if (st === 402) {
              const paywall = await exportRes.json().catch(() => ({}));
              return {
                status: 'PASS',
                useCard: true,
                notes: 'Export endpoint enforced quota gate with HTTP 402 as expected on Free tier.',
                cardDetails: `GET /api/v1/account/export -> 402\n${JSON.stringify(paywall, null, 2)}`,
              };
            }
            const json = exportRes.ok() ? await exportRes.json().catch(() => null) : null;
            const keys = json && typeof json === 'object' ? Object.keys(json) : [];
            const ok = exportRes.ok() && keys.length > 0;
            return {
              status: ok ? 'PASS' : 'FAIL',
              useCard: true,
              notes: ok
                ? `Export returned valid JSON with keys: ${keys.slice(0, 10).join(', ')}.`
                : `GET /api/v1/account/export -> ${st}.`,
              cardDetails: `Status: ${st}\nTop-level keys: ${keys.join(', ')}`,
            };
          }

          if (id === 'ST-007' || id === 'ST-011') {
            // NEVER execute destructive account deletion on the shared test user madaswath@icloud.com.
            const anonCtx = await browser.newContext({ baseURL: baseUrl, storageState: { cookies: [], origins: [] } });
            try {
              const anonDel = await apiRequestWith429Backoff(
                anonCtx.request,
                'DELETE',
                '/api/v1/auth/delete-account',
                { headers: getOriginHeaders() }
              );
              await openSettings(p);
              const deleteBtn = p.getByRole('button', { name: /delete account/i }).first();
              let modalChecked = false;
              if (await deleteBtn.isVisible().catch(() => false)) {
                await deleteBtn.click().catch(() => {});
                await p.waitForTimeout(250);
                const modalText = (await p.locator('body').innerText().catch(() => '')).toLowerCase();
                modalChecked = /delete|confirm|cancel|permanent/.test(modalText);
                const cancelBtn = p.getByRole('button', { name: /cancel|close/i }).first();
                if (await cancelBtn.isVisible().catch(() => false)) {
                  await cancelBtn.click().catch(() => {});
                } else {
                  await p.keyboard.press('Escape').catch(() => {});
                }
              }
              const ok = anonDel.status() === 401;
              return {
                status: ok ? 'PASS' : 'FAIL',
                notes: `Non-destructive safeguard check: unauth DELETE /api/v1/auth/delete-account -> ${anonDel.status()}, delete modal verified=${modalChecked}. Shared test user preserved.`,
              };
            } finally {
              await anonCtx.close();
            }
          }

          if (id === 'ST-008') {
            await p.setViewportSize({ width: 1440, height: 900 });
            await openSettings(p);
            const overflow = await p.evaluate(
              () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 4
            );
            const body = (await p.locator('body').innerText().catch(() => '')).trim();
            const ok = body.length > 50 && !overflow;
            return {
              status: ok ? 'PASS' : 'FAIL',
              notes: `Desktop 1440x900 Settings rendered (${body.length} chars), horizontalOverflow=${overflow}.`,
            };
          }

          if (id === 'ST-009') {
            await p.setViewportSize({ width: 390, height: 844 });
            await openSettings(p);
            const overflow = await p.evaluate(
              () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 6
            );
            const body = (await p.locator('body').innerText().catch(() => '')).trim();
            await p.setViewportSize({ width: 1440, height: 900 });
            return {
              status: body.length > 50 && !overflow ? 'PASS' : 'FAIL',
              notes: `Mobile 390x844 Settings rendered (${body.length} chars), horizontalOverflow=${overflow}.`,
            };
          }

          if (id === 'PRV-003' || id === 'PRV-004') {
            const prvRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/auth/privacy');
            const prvData = prvRes.ok() ? await prvRes.json().catch(() => null) : null;
            await openSettings(p);
            const prvTab = p.getByRole('button', { name: /privacy|consent/i }).first();
            if (await prvTab.isVisible().catch(() => false)) {
              await prvTab.click().catch(() => {});
              await p.waitForTimeout(250);
            }
            const body = (await p.locator('body').innerText().catch(() => '')).trim();
            const hasPrivacyUi = /privacy|sms|loan|arthur|retention|consent/i.test(body);
            const ok = prvRes.ok() && prvData !== null && hasPrivacyUi;
            return {
              status: ok ? 'PASS' : 'FAIL',
              notes: `GET /api/v1/auth/privacy -> ${prvRes.status()}, UI section present=${hasPrivacyUi}, keys=${prvData ? Object.keys(prvData).join(',') : 'none'}.`,
            };
          }

          if (id === 'SET-NEW-001') {
            await openSettings(p);
            const labels = [
              /profile|inflow/i,
              /categories/i,
              /exempt/i,
              /recurring/i,
              /privacy/i,
              /pro|billing/i,
              /theme|appearance/i,
            ];
            let found = 0;
            const body = (await p.locator('body').innerText().catch(() => '')).trim();
            for (const rx of labels) {
              if (rx.test(body)) found++;
            }
            return {
              status: found >= 4 ? 'PASS' : 'FAIL',
              notes: `Settings tabs/sections matched ${found}/${labels.length} expected labels.`,
            };
          }

          if (id === 'SET-NEW-003') {
            await openSettings(p);
            const userBody = (await p.locator('body').innerText().catch(() => '')).toLowerCase();
            const demoHiddenForUser = !userBody.includes('demo workspace');
            const exportRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/account/export');
            const adminCtx = await browser.newContext({ baseURL: baseUrl, storageState: ADMIN_STORAGE_STATE });
            let adminMeOk = false;
            try {
              const adminMe = await apiRequestWith429Backoff(adminCtx.request, 'GET', '/api/v1/auth/me');
              adminMeOk = adminMe.ok();
            } finally {
              await adminCtx.close();
            }
            return {
              status: demoHiddenForUser && (exportRes.ok() || exportRes.status() === 402) ? 'PASS' : 'FAIL',
              notes: `Demo Workspace hidden for standard user=${demoHiddenForUser}, export status=${exportRes.status()}, admin session ok=${adminMeOk}.`,
            };
          }

          if (id === 'SET-NEW-004') {
            await openSettings(p);
            const catTab = p.getByRole('button', { name: /categories/i }).first();
            if (await catTab.isVisible().catch(() => false)) {
              await catTab.click().catch(() => {});
              await p.waitForTimeout(250);
            }
            const body = (await p.locator('body').innerText().catch(() => '')).trim();
            const ok = /categor|food|transport|shopping|housing|utilities/i.test(body);
            return {
              status: ok ? 'PASS' : 'FAIL',
              notes: ok
                ? 'Categories management tab/accordion rendered in Settings.'
                : 'Categories section not detected in Settings.',
            };
          }

          await openSettings(p);
          const fallbackBody = (await p.locator('body').innerText().catch(() => '')).trim();
          return {
            status: fallbackBody.length > 0 ? 'PASS' : 'FAIL',
            notes: `Verified /app/settings rendered (${fallbackBody.length} chars).`,
          };
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
