import fs from 'node:fs';
import path from 'node:path';
import { APIRequestContext, Page } from '@playwright/test';

export type CaseStatus = 'PASS' | 'FAIL' | 'SKIPPED_PROD_ONLY' | 'BLOCKED';

export interface ManifestCase {
  testId: string;
  sheet: string;
  route: string;
  category: string;
  title: string;
  preconditions: string;
  steps: string;
  expected: string;
  testData: string;
  priority: string;
  source: string;
  launchGate: string;
}

export interface CaseResult {
  testId: string;
  sheet: string;
  route: string;
  title: string;
  priority: string;
  launchGate: string;
  status: CaseStatus;
  durationMs: number;
  screenshotPath: string;
  error: string | null;
  notes: string;
}

const TEST_ROOT = path.resolve(process.cwd(), 'test');
const MANIFEST_PATH = path.join(TEST_ROOT, 'manifest.json');
const CB_PATH = path.join(TEST_ROOT, '.circuit_breaker.json');

let cachedManifest: { total: number; sheets: Record<string, number>; cases: ManifestCase[] } | null = null;

export function loadManifest() {
  if (!cachedManifest) {
    cachedManifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf-8'));
  }
  return cachedManifest!;
}

export function getSheetCases(sheet: string): ManifestCase[] {
  return loadManifest().cases.filter((c) => c.sheet === sheet);
}

export function ensureSheetDirs(sheet: string): { sheetDir: string; shotsDir: string } {
  const sheetDir = path.join(TEST_ROOT, sheet);
  const shotsDir = path.join(sheetDir, 'screenshots');
  fs.mkdirSync(shotsDir, { recursive: true });
  return { sheetDir, shotsDir };
}

export function sanitizeId(id: string): string {
  return id.replace(/[^A-Za-z0-9_.-]/g, '_');
}

export function getBaseUrl(): string {
  return (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
}

export function getOriginHeaders(): Record<string, string> {
  return { Origin: getBaseUrl() };
}

export const ORIGIN_HEADERS = {
  Origin: process.env.BASE_URL || 'http://localhost:3000',
};

export function isProdEnv(): boolean {
  return (process.env.TEST_ENV || 'local').toLowerCase() === 'production';
}

export function isRateLimitTest(testId: string): boolean {
  return ['LA-006', 'LA-015', 'API-009'].some((id) => testId.startsWith(id));
}

export function isAuthNegativeTest(testId: string, title = ''): boolean {
  return (
    isRateLimitTest(testId) ||
    ['LA-014', 'AD-001', 'SEC-001', 'API-002', 'API-003'].some((id) => testId.startsWith(id)) ||
    /unauthenticated|unauthorized|401|reject|guard|restrict/i.test(title)
  );
}

interface CBState {
  consecutive401: number;
  consecutive429: number;
  tripped: boolean;
  reason: string | null;
}

export function resetCircuitBreaker(): void {
  const state: CBState = { consecutive401: 0, consecutive429: 0, tripped: false, reason: null };
  fs.mkdirSync(TEST_ROOT, { recursive: true });
  fs.writeFileSync(CB_PATH, JSON.stringify(state, null, 2));
}

export function readCircuitBreaker(): CBState {
  if (!fs.existsSync(CB_PATH)) {
    return { consecutive401: 0, consecutive429: 0, tripped: false, reason: null };
  }
  try {
    return JSON.parse(fs.readFileSync(CB_PATH, 'utf-8'));
  } catch {
    return { consecutive401: 0, consecutive429: 0, tripped: false, reason: null };
  }
}

export function recordCircuitBreakerOutcome(opts: {
  testId: string;
  title: string;
  status: CaseStatus;
  error: string | null;
}): void {
  const state = readCircuitBreaker();
  if (opts.status === 'PASS' || opts.status === 'SKIPPED_PROD_ONLY') {
    state.consecutive401 = 0;
    state.consecutive429 = 0;
    fs.writeFileSync(CB_PATH, JSON.stringify(state, null, 2));
    return;
  }
  const msg = `${opts.error || ''}`;
  const hit401 = /\b401\b|Unauthorized/i.test(msg) && !isAuthNegativeTest(opts.testId, opts.title);
  const hit429 = /\b429\b|Too Many Requests/i.test(msg) && !isRateLimitTest(opts.testId);

  state.consecutive401 = hit401 ? state.consecutive401 + 1 : 0;
  state.consecutive429 = hit429 ? state.consecutive429 + 1 : 0;

  if (state.consecutive401 >= 2) {
    state.tripped = true;
    state.reason = `CIRCUIT_BREAKER_401: 2 consecutive unexpected 401 Unauthorized failures (latest: ${opts.testId})`;
  } else if (state.consecutive429 >= 2) {
    state.tripped = true;
    state.reason = `CIRCUIT_BREAKER_429: 2 consecutive unexpected 429 Too Many Requests failures (latest: ${opts.testId})`;
  }
  fs.writeFileSync(CB_PATH, JSON.stringify(state, null, 2));
  if (state.tripped) {
    throw new Error(state.reason || 'Circuit breaker tripped');
  }
}

export async function apiRequestWith429Backoff(
  request: APIRequestContext,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  urlPath: string,
  options?: { data?: unknown; headers?: Record<string, string>; isRateLimitCase?: boolean }
) {
  const headers = { ...getOriginHeaders(), ...(options?.headers || {}) };
  const doCall = () => {
    switch (method) {
      case 'GET':
        return request.get(urlPath, { headers });
      case 'POST':
        return request.post(urlPath, { headers, data: options?.data });
      case 'PUT':
        return request.put(urlPath, { headers, data: options?.data });
      case 'PATCH':
        return request.patch(urlPath, { headers, data: options?.data });
      case 'DELETE':
        return request.delete(urlPath, { headers, data: options?.data });
    }
  };
  let res = await doCall();
  if (res.status() === 429 && !options?.isRateLimitCase) {
    const retryAfterRaw = res.headers()['retry-after'];
    const waitMs = retryAfterRaw && !Number.isNaN(Number(retryAfterRaw))
      ? Math.min(Number(retryAfterRaw) * 1000, 30_000)
      : 5_000;
    await new Promise((r) => setTimeout(r, waitMs));
    res = await doCall();
    if (res.status() === 429) {
      await new Promise((r) => setTimeout(r, 15_000));
      res = await doCall();
    }
  }
  return res;
}

export async function captureScreenshot(
  page: Page,
  sheet: string,
  testId: string,
  status: CaseStatus
): Promise<string> {
  const { shotsDir } = ensureSheetDirs(sheet);
  const fileName = `${sanitizeId(testId)}_${status}.png`;
  const fullPath = path.join(shotsDir, fileName);
  try {
    await page.screenshot({ path: fullPath, fullPage: true, timeout: 10_000 });
  } catch {
    await page.screenshot({ path: fullPath, fullPage: false, timeout: 10_000 }).catch(() => {});
  }
  return path.relative(TEST_ROOT, fullPath);
}

export async function captureEvidenceCard(
  page: Page,
  sheet: string,
  testId: string,
  status: CaseStatus,
  title: string,
  details: string
): Promise<string> {
  const colorMap: Record<CaseStatus, string> = {
    PASS: '#065f46',
    FAIL: '#991b1b',
    SKIPPED_PROD_ONLY: '#92400e',
    BLOCKED: '#374151',
  };
  const bgMap: Record<CaseStatus, string> = {
    PASS: '#ecfdf5',
    FAIL: '#fef2f2',
    SKIPPED_PROD_ONLY: '#fffbeb',
    BLOCKED: '#f3f4f6',
  };
  const escaped = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  await page.setContent(`
    <!doctype html>
    <html>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background:#09090b; color:#fafafa; margin:0; padding:48px;">
        <div style="max-width:860px; margin:0 auto; border:1px solid #27272a; border-radius:16px; background:#18181b; padding:32px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:20px;">
            <span style="font-family:monospace; font-size:14px; color:#a1a1aa;">${escaped(sheet)} · ${escaped(testId)}</span>
            <span style="padding:4px 12px; border-radius:999px; font-size:12px; font-weight:700; color:${colorMap[status]}; background:${bgMap[status]};">${escaped(status)}</span>
          </div>
          <h1 style="font-size:22px; margin:0 0 16px 0;">${escaped(title)}</h1>
          <pre style="white-space:pre-wrap; word-break:break-word; font-family:monospace; font-size:13px; background:#09090b; border:1px solid #27272a; border-radius:10px; padding:18px; color:#d4d4d8; margin:0;">${escaped(details)}</pre>
        </div>
      </body>
    </html>
  `);
  return captureScreenshot(page, sheet, testId, status);
}

export function writeSheetResults(sheet: string, results: CaseResult[]): void {
  const { sheetDir } = ensureSheetDirs(sheet);
  const outPath = path.join(sheetDir, 'results.json');
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2));
}

export function upsertSheetResult(sheet: string, entry: CaseResult): void {
  const { sheetDir } = ensureSheetDirs(sheet);
  const outPath = path.join(sheetDir, 'results.json');
  let list: CaseResult[] = [];
  if (fs.existsSync(outPath)) {
    try {
      list = JSON.parse(fs.readFileSync(outPath, 'utf-8'));
    } catch {
      list = [];
    }
  }
  const idx = list.findIndex((r) => r.testId === entry.testId);
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  fs.writeFileSync(outPath, JSON.stringify(list, null, 2));
}
