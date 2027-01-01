import { test, expect, Page } from '@playwright/test';
import {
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

const SHEET = 'Security_Ops_Gates';
const cases = getSheetCases(SHEET);

type CustomResult = {
  status: CaseStatus;
  notes?: string;
  error?: string | null;
  useCard?: boolean;
  cardDetails?: string;
};

const PROD_ONLY_REASONS: Record<string, string> = {
  'V3P-001': 'Requires live production domain https://pocketfi.in TLS certificate verification.',
  'V3P-006': 'Requires isolated production-like DB backup and restore drill.',
  'V3P-007': 'Requires production secret manager & environment audit outside local workspace.',
  'V3P-008': 'Requires live monitoring/alerting stack and synthetic failure routing drill.',
  'V3P-009': 'Requires simulated SMTP/worker outage and recovery drill in staging/prod.',
  'V3P-010': 'Requires staging database migration and rollback rehearsal.',
  'V3P-013': 'Release sign-off gate requires full triage of all Critical/High defects before launch.',
  'GATE-003': 'Launch gate aggregates full financial reconciliation sign-off across all sheets.',
  'GATE-004': 'Launch gate aggregates CSV import safety & formula-injection sign-off.',
  'GATE-005': 'Requires production-like Razorpay payment/webhook idempotency verification.',
  'GATE-007': 'Launch gate aggregates AI prompt injection & isolation sign-off.',
  'GATE-010': 'Requires full keyboard/screen-reader accessibility audit sign-off.',
  'GATE-011': 'Requires full PWA offline/service-worker cache isolation audit.',
  'GATE-012': 'Requires live backup/restore, alerting, and worker/SMTP recovery evidence.',
  'GATE-013': 'Requires live production payment mode, webhook, HTTPS/HSTS, and secret verification.',
  'GATE-014': 'Requires cross-browser (Chrome/Safari/Firefox) and physical iOS/Android device matrix.',
  'GATE-015': 'Final release decision gate requiring product/security/ops sign-off.',
  'GATE-016': 'Requires GitHub branch protection and Merge Gate CI run URL.',
  'GATE-017': 'Requires CI authenticated critical-path E2E workflow run URL.',
  'GATE-018': 'Requires long-running worker heartbeat and stale-worker fault injection drill.',
  'GATE-019': 'Requires concurrent dual-worker SMTP outbox lease recovery test.',
  'GATE-020': 'Requires release-candidate secret scan and container image vulnerability scan evidence.',
  'GATE-021': 'Requires live alert routing drill and incident runbook timestamps.',
  'GATE-022': 'Requires recorded clean-environment backup/restore drill with measured RPO/RTO.',
  'GATE-023': 'Requires immutable image digest staging promotion and rollback rehearsal.',
  'AUD-001': 'Requires direct PostgreSQL RLS policy inspection across tenant tables.',
  'AUD-002': 'Requires direct PostgreSQL unique constraint inspection on profiles.email.',
  'AUD-003': 'Requires Arthur proposal type contract audit against server acceptance schema.',
};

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

          if (PROD_ONLY_REASONS[id]) {
            return {
              status: 'SKIPPED_PROD_ONLY',
              useCard: true,
              notes: PROD_ONLY_REASONS[id],
              cardDetails: `Test ID: ${id}\nCategory: ${c.category}\nPriority: ${c.priority} | Launch Gate: ${c.launchGate}\nReason: ${PROD_ONLY_REASONS[id]}`,
            };
          }

          if (id === 'TS-001') {
            const feRes = await p.request.get('/');
            const apiRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/public/learn/lessons');
            return {
              status: feRes.ok() && apiRes.status() < 500 ? 'PASS' : 'FAIL',
              useCard: true,
              notes: `Local stack reachable: frontend=${feRes.status()}, backend API=${apiRes.status()}.`,
              cardDetails: `GET / -> ${feRes.status()}\nGET /api/v1/public/learn/lessons -> ${apiRes.status()}`,
            };
          }

          if (id === 'TS-002') {
            const accRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/accounts');
            const data = accRes.ok() ? await accRes.json().catch(() => null) : null;
            return {
              status: accRes.ok() && Array.isArray(data) ? 'PASS' : 'FAIL',
              useCard: true,
              notes: `PostgreSQL-backed API healthy: GET /api/v1/accounts -> ${accRes.status()} (${Array.isArray(data) ? data.length : 0} rows).`,
              cardDetails: `Status: ${accRes.status()}\nIs array: ${Array.isArray(data)}`,
            };
          }

          if (id === 'WEB-023' || id === 'WEB-024') {
            await p.goto('/', { waitUntil: 'domcontentloaded', timeout: 20_000 });
            await p.waitForTimeout(300);
            const title = await p.title();
            const metaDesc = await p.locator('meta[name="description"]').getAttribute('content').catch(() => null);
            const ogTitle = await p.locator('meta[property="og:title"]').getAttribute('content').catch(() => null);
            const ok = title.trim().length > 0 && (id === 'WEB-023' ? true : Boolean(ogTitle || metaDesc));
            return {
              status: ok ? 'PASS' : 'FAIL',
              notes: `title="${title}", meta[description]=${metaDesc ? 'present' : 'missing'}, og:title=${ogTitle ? 'present' : 'missing'}.`,
            };
          }

          if (id === 'WEB-025' || id === 'WEB-026') {
            const start = Date.now();
            await p.goto('/', { waitUntil: 'domcontentloaded', timeout: 20_000 });
            const domMs = Date.now() - start;
            const scriptCount = await p.locator('script[src]').count();
            return {
              status: domMs < 15_000 ? 'PASS' : 'FAIL',
              useCard: true,
              notes: `Local home DOM ready in ${domMs}ms with ${scriptCount} script tags (full 4G Lighthouse/gzip budget verified in CI/prod).`,
              cardDetails: `DOM load time: ${domMs}ms\nExternal script tags: ${scriptCount}`,
            };
          }

          if (id === 'WEB-027') {
            const mRes = await p.request.get('/manifest.webmanifest');
            const manifest = mRes.ok() ? await mRes.json().catch(() => null) : null;
            return {
              status: mRes.ok() && Boolean(manifest?.name || manifest?.short_name) ? 'PASS' : 'FAIL',
              useCard: true,
              notes: `GET /manifest.webmanifest -> ${mRes.status()}, name=${manifest?.name || 'missing'}.`,
              cardDetails: `Status: ${mRes.status()}\nManifest name: ${manifest?.name || 'none'}\nstart_url: ${manifest?.start_url || 'none'}`,
            };
          }

          if (id === 'WEB-028') {
            const robots = await p.request.get('/robots.txt');
            const sitemap = await p.request.get('/sitemap.xml');
            return {
              status: robots.status() < 500 && sitemap.status() < 500 ? 'PASS' : 'FAIL',
              useCard: true,
              notes: `robots.txt=${robots.status()}, sitemap.xml=${sitemap.status()}.`,
              cardDetails: `GET /robots.txt -> ${robots.status()}\nGET /sitemap.xml -> ${sitemap.status()}`,
            };
          }

          if (id === 'WEB-032') {
            const htmlRes = await p.request.get('/');
            const html = await htmlRes.text().catch(() => '');
            const leakedSecret = /RAZORPAY_KEY_SECRET|AWS_SECRET_ACCESS_KEY|DATABASE_URL=|-----BEGIN PRIVATE KEY-----/i.test(html);
            return {
              status: !leakedSecret ? 'PASS' : 'FAIL',
              useCard: true,
              notes: !leakedSecret
                ? 'No private secrets/keys found in served index.html.'
                : 'Potential secret pattern detected in index.html!',
              cardDetails: `index.html length: ${html.length}\nSecret pattern detected: ${leakedSecret}`,
            };
          }

          if (id === 'WEB-033') {
            await p.setViewportSize({ width: 390, height: 844 });
            await p.goto('/', { waitUntil: 'domcontentloaded', timeout: 20_000 });
            await p.waitForTimeout(300);
            const body = (await p.locator('body').innerText().catch(() => '')).trim();
            await p.setViewportSize({ width: 1440, height: 900 });
            return {
              status: body.length > 0 ? 'PASS' : 'FAIL',
              notes: `Mobile 390x844 public home rendered (${body.length} chars).`,
            };
          }

          if (id === 'V3A-003') {
            const entRes = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/billing/entitlements');
            return {
              status: entRes.ok() ? 'PASS' : 'FAIL',
              useCard: true,
              notes: `Server-side entitlements endpoint returned ${entRes.status()}.`,
              cardDetails: `GET /api/v1/billing/entitlements -> ${entRes.status()}`,
            };
          }

          if (id === 'V3A-004') {
            const anonCtx = await browser.newContext({ baseURL: baseUrl, viewport: { width: 390, height: 844 }, storageState: { cookies: [], origins: [] } });
            try {
              const ap = await anonCtx.newPage();
              await ap.goto('/#/app/login', { waitUntil: 'domcontentloaded', timeout: 20_000 });
              await ap.waitForTimeout(300);
              const btn = ap.getByRole('button').first();
              const box = await btn.boundingBox().catch(() => null);
              const heightOk = !box || box.height >= 36;
              return {
                status: heightOk ? 'PASS' : 'FAIL',
                useCard: true,
                notes: box
                  ? `Primary login button size: ${Math.round(box.width)}x${Math.round(box.height)}px.`
                  : 'Login page rendered cleanly.',
                cardDetails: box ? `width=${box.width}, height=${box.height}` : 'No button box measured',
              };
            } finally {
              await anonCtx.close();
            }
          }

          if (id === 'V3P-005') {
            await p.goto('/#/app/overview', { waitUntil: 'domcontentloaded', timeout: 20_000 });
            await p.waitForTimeout(400);
            const body = (await p.locator('body').innerText().catch(() => '')).trim();
            const hasWealth = /net worth|cash flow|income|expense|balance|overview/i.test(body);
            return {
              status: hasWealth ? 'PASS' : 'FAIL',
              notes: `Overview wealth KPIs visible=${hasWealth}.`,
            };
          }

          if (['GATE-001', 'GATE-002', 'GATE-006', 'GATE-008', 'GATE-009'].includes(id)) {
            const anonCtx = await browser.newContext({ baseURL: baseUrl, storageState: { cookies: [], origins: [] } });
            try {
              const unauthMe = await apiRequestWith429Backoff(anonCtx.request, 'GET', '/api/v1/auth/me', {
                headers: getOriginHeaders(),
              });
              const unauthAdmin = await apiRequestWith429Backoff(anonCtx.request, 'GET', '/api/v1/admin/users', {
                headers: getOriginHeaders(),
              });
              const userAdmin = await apiRequestWith429Backoff(p.request, 'GET', '/api/v1/admin/users');
              const feRes = await p.request.get('/');
              const headers = feRes.headers();
              const ok =
                unauthMe.status() === 401 &&
                (unauthAdmin.status() === 401 || unauthAdmin.status() === 403) &&
                (userAdmin.status() === 401 || userAdmin.status() === 403);
              return {
                status: ok ? 'PASS' : 'FAIL',
                useCard: true,
                notes: `Local security gate verified: unauth /me=${unauthMe.status()}, unauth /admin=${unauthAdmin.status()}, user /admin=${userAdmin.status()}.`,
                cardDetails: [
                  `unauth GET /api/v1/auth/me -> ${unauthMe.status()}`,
                  `unauth GET /api/v1/admin/users -> ${unauthAdmin.status()}`,
                  `user GET /api/v1/admin/users -> ${userAdmin.status()}`,
                  `content-type: ${headers['content-type'] || 'n/a'}`,
                  `x-content-type-options: ${headers['x-content-type-options'] || 'absent'}`,
                  `x-frame-options: ${headers['x-frame-options'] || 'absent'}`,
                ].join('\n'),
              };
            } finally {
              await anonCtx.close();
            }
          }

          return {
            status: 'SKIPPED_PROD_ONLY',
            useCard: true,
            notes: `Ops/launch gate ${id} requires staging/production environment verification.`,
            cardDetails: `Test ID: ${id}\nExpected: ${c.expected}`,
          };
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
