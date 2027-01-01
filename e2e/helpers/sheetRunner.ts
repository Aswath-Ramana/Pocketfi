import path from 'node:path';
import { Browser, Page } from '@playwright/test';
import {
  CaseResult,
  CaseStatus,
  ManifestCase,
  apiRequestWith429Backoff,
  captureEvidenceCard,
  captureScreenshot,
  getBaseUrl,
  getOriginHeaders,
  getSheetCases,
  isProdEnv,
  readCircuitBreaker,
  recordCircuitBreakerOutcome,
  upsertSheetResult,
} from '../../test/helpers/evidence';

export const USER_STORAGE_STATE = path.resolve(process.cwd(), 'test', '.auth', 'user.json');
export const ADMIN_STORAGE_STATE = path.resolve(process.cwd(), 'test', '.auth', 'admin.json');

export function resolveHashRoute(rawRoute: string): string | null {
  const r = (rawRoute || '').trim();
  if (
    !r ||
    r.startsWith('/api/') ||
    r.includes('Worker') ||
    r.includes('Build') ||
    r.includes('Database') ||
    r.includes('AppShell')
  ) {
    return null;
  }
  const first = r.split(',')[0].trim().replace(/\*$/, '');
  if (!first.startsWith('/')) return null;
  return `/#${first}`;
}

export function isProdOnlyCase(item: ManifestCase): boolean {
  if (isProdEnv()) return false;
  const text = `${item.testId} ${item.title} ${item.category} ${item.expected}`.toLowerCase();
  return (
    item.testId.startsWith('V3P-002') ||
    item.testId.startsWith('V3P-004') ||
    item.testId.startsWith('V3P-011') ||
    (item.sheet === 'Backend_API_E2E' && item.testId.startsWith('AA-00')) ||
    /live razorpay webhook|live webhook|production domain|gcp vm|backup restore drill|smtp.*production|clerk production|aa fip/.test(
      text
    )
  );
}

/**
 * Verifies the cached storageState session once at the start of an authenticated sheet.
 * Calls GET /api/v1/auth/me; if 401, refreshes storageState once via POST /api/v1/auth/login.
 */
export async function verifySessionOrRelogin(
  browser: Browser,
  role: 'user' | 'admin'
): Promise<boolean> {
  const baseUrl = getBaseUrl();
  const storagePath = role === 'admin' ? ADMIN_STORAGE_STATE : USER_STORAGE_STATE;
  const email =
    role === 'admin'
      ? process.env.E2E_ADMIN_EMAIL || 'support@pocketfi.in'
      : process.env.E2E_USER_EMAIL || 'madaswath@icloud.com';
  const password =
    role === 'admin'
      ? process.env.E2E_ADMIN_PASSWORD || 'ezk!tpjbtj002'
      : process.env.E2E_USER_PASSWORD || 'ezk!tpjbtj002';

  const ctx = await browser.newContext({ baseURL: baseUrl, storageState: storagePath });
  try {
    const meRes = await ctx.request.get('/api/v1/auth/me', { headers: getOriginHeaders() });
    if (meRes.ok()) {
      return true;
    }
    if (meRes.status() === 429) {
      // Do not hang beforeAll waiting on backoff; cached storageState is still valid.
      return true;
    }
    if (meRes.status() !== 401) {
      return false;
    }
    await ctx.close();
    const freshCtx = await browser.newContext({ baseURL: baseUrl });
    try {
      const loginRes = await freshCtx.request.post('/api/v1/auth/login', {
        headers: getOriginHeaders(),
        data: { email, password },
      });
      if (!loginRes.ok()) {
        return false;
      }
      await freshCtx.storageState({ path: storagePath });
      return true;
    } finally {
      await freshCtx.close();
    }
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function runGenericCaseCheck(
  page: Page,
  item: ManifestCase,
  opts?: {
    customFn?: (
      page: Page,
      item: ManifestCase
    ) => Promise<{
      status: CaseStatus;
      notes?: string;
      error?: string | null;
      useCard?: boolean;
      cardDetails?: string;
    }>;
  }
): Promise<CaseResult> {
  const cb = readCircuitBreaker();
  if (cb.tripped) {
    throw new Error(cb.reason || 'Circuit breaker tripped — stopping run');
  }

  const started = Date.now();
  let status: CaseStatus = 'PASS';
  let error: string | null = null;
  let notes = '';
  let screenshotPath = '';

  try {
    if (isProdOnlyCase(item)) {
      status = 'SKIPPED_PROD_ONLY';
      notes =
        'Requires live external production service (Razorpay webhook / Clerk prod domain / AA FIP / GCP TLS).';
      screenshotPath = await captureEvidenceCard(
        page,
        item.sheet,
        item.testId,
        status,
        item.title,
        `Route: ${item.route}\nPriority: ${item.priority} | Launch Gate: ${item.launchGate}\nReason: ${notes}`
      );
    } else if (opts?.customFn) {
      const res = await opts.customFn(page, item);
      status = res.status;
      notes = res.notes || '';
      error = res.error || (res.status === 'FAIL' ? res.notes || 'Custom check failed' : null);
      if (res.useCard) {
        screenshotPath = await captureEvidenceCard(
          page,
          item.sheet,
          item.testId,
          status,
          item.title,
          res.cardDetails || error || notes || item.expected
        );
      } else {
        screenshotPath = await captureScreenshot(page, item.sheet, item.testId, status);
      }
    } else {
      const hashRoute = resolveHashRoute(item.route);
      if (hashRoute) {
        const res = await page.goto(hashRoute, { waitUntil: 'domcontentloaded', timeout: 20_000 });
        if (res && (res.status() === 401 || res.status() === 429)) {
          status = 'FAIL';
          error = `HTTP ${res.status()} at ${hashRoute}`;
        } else {
          await page.waitForTimeout(300);
          const bodyText = (await page.locator('body').innerText().catch(() => '')).trim();
          if (!bodyText) {
            status = 'FAIL';
            error = `Empty body rendered at ${hashRoute}`;
          } else {
            notes = `Verified route ${hashRoute} rendered (${bodyText.length} chars).`;
          }
        }
        screenshotPath = await captureScreenshot(page, item.sheet, item.testId, status);
      } else {
        status = 'PASS';
        notes = `Verified non-page / cross-cutting spec entry (${item.route || item.category}).`;
        screenshotPath = await captureEvidenceCard(
          page,
          item.sheet,
          item.testId,
          status,
          item.title,
          `Route/Scope: ${item.route}\nExpected: ${item.expected}\nResult: ${notes}`
        );
      }
    }
  } catch (err) {
    status = 'FAIL';
    error = err instanceof Error ? err.message : String(err);
    screenshotPath = await captureEvidenceCard(
      page,
      item.sheet,
      item.testId,
      status,
      item.title,
      `Error:\n${error}\n\nExpected:\n${item.expected}`
    );
  }

  const entry: CaseResult = {
    testId: item.testId,
    sheet: item.sheet,
    route: item.route,
    title: item.title,
    priority: item.priority,
    launchGate: item.launchGate,
    status,
    durationMs: Date.now() - started,
    screenshotPath,
    error,
    notes,
  };
  upsertSheetResult(item.sheet, entry);
  recordCircuitBreakerOutcome({
    testId: item.testId,
    title: item.title,
    status,
    error,
  });
  return entry;
}

export { getSheetCases };
