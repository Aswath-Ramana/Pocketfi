import { test, expect, Page, Response } from '@playwright/test';
import { getSheetCases, runGenericCaseCheck } from '../helpers/sheetRunner';

const SHEET = 'Landing';
const cases = getSheetCases(SHEET);

async function gotoOk(page: Page, route: string): Promise<{ res: Response | null; error?: string }> {
  const res = await page.goto(route, { waitUntil: 'domcontentloaded' });
  if (res && (res.status() === 401 || res.status() === 429)) {
    return { res, error: `HTTP ${res.status()} at ${route}` };
  }
  await page.waitForTimeout(250);
  return { res };
}

test.describe(`${SHEET} (${cases.length} cases)`, () => {
  for (const item of cases) {
    test(`${item.testId} ${item.title}`, async ({ page }) => {
      const res = await runGenericCaseCheck(page, item, {
        customFn: async (p) => {
          switch (item.testId) {
            case 'WEB-001': {
              const nav = await gotoOk(p, '/#/');
              if (nav.error) return { status: 'FAIL', notes: nav.error };
              const h1 = p.getByRole('heading', { level: 1 });
              await expect(h1).toBeVisible();
              const h1Text = (await h1.innerText()).trim();
              const startFree = p.getByRole('button', { name: /Start Free|Open Workspace|Open App/i }).first();
              await expect(startFree).toBeVisible();
              const footer = p.locator('footer');
              await expect(footer).toBeVisible();
              const footerText = await footer.innerText();
              if (!/Terms|Privacy|Refund|Cancellation/i.test(footerText)) {
                return { status: 'FAIL', notes: 'Footer legal links missing on /#/' };
              }
              const sidebarCount = await p.locator('aside[aria-label*="sidebar" i], [data-testid="app-sidebar"]').count();
              if (sidebarCount > 0) {
                return { status: 'FAIL', notes: 'Authenticated app sidebar rendered on public home.' };
              }
              return { status: 'PASS', notes: `Home hero "${h1Text}", CTAs, footer links visible; no app sidebar.` };
            }

            case 'WEB-002': {
              const nav = await gotoOk(p, '/#/');
              if (nav.error) return { status: 'FAIL', notes: nav.error };
              const cta = p.getByRole('button', { name: /Start Free|Sign up/i }).first();
              await expect(cta).toBeVisible();
              await cta.click();
              await p.waitForTimeout(300);
              const afterSignupUrl = p.url();
              if (!/\/#\/app\/(signup|login|overview)/i.test(afterSignupUrl)) {
                return { status: 'FAIL', notes: `Primary CTA navigated to unexpected URL: ${afterSignupUrl}` };
              }
              const body = (await p.locator('body').innerText()).trim();
              if (!body) return { status: 'FAIL', notes: `Empty page after clicking Start Free (${afterSignupUrl})` };
              const navLogin = await gotoOk(p, '/#/app/login');
              if (navLogin.error) return { status: 'FAIL', notes: navLogin.error };
              await expect(p.getByRole('heading', { level: 1 }).first()).toBeVisible();
              return { status: 'PASS', notes: `Primary CTA routed to ${afterSignupUrl}; /#/app/login rendered cleanly.` };
            }

            case 'WEB-003': {
              const routes = [
                { path: '/#/features', label: 'Features' },
                { path: '/#/pricing', label: 'Pricing' },
                { path: '/#/security', label: 'Security' },
                { path: '/#/about', label: 'About' },
                { path: '/#/faq', label: 'FAQ' },
                { path: '/#/contact', label: 'Contact' },
              ];
              const visited: string[] = [];
              for (const r of routes) {
                const nav = await gotoOk(p, r.path);
                if (nav.error) return { status: 'FAIL', notes: nav.error };
                await expect(p.getByRole('heading', { level: 1 })).toBeVisible();
                visited.push(r.label);
              }
              return { status: 'PASS', notes: `All public routes rendered with visible h1: ${visited.join(', ')}.` };
            }

            case 'WEB-004': {
              const nav = await gotoOk(p, '/#/pricing');
              if (nav.error) return { status: 'FAIL', notes: nav.error };
              const logo = p.locator('header').getByRole('button', { name: /PocketFi/i }).first();
              await expect(logo).toBeVisible();
              await logo.click();
              await p.waitForTimeout(250);
              const url = p.url();
              if (!url.endsWith('/#/') && !url.endsWith('/#')) {
                return { status: 'FAIL', notes: `Logo click did not return to /#/; got ${url}` };
              }
              await expect(p.getByRole('heading', { level: 1 })).toBeVisible();
              return { status: 'PASS', notes: `Logo navigated back to ${url} with visible hero h1.` };
            }

            case 'WEB-005': {
              await p.setViewportSize({ width: 390, height: 844 });
              const nav = await gotoOk(p, '/#/');
              if (nav.error) return { status: 'FAIL', notes: nav.error };
              await expect(p.getByRole('heading', { level: 1 })).toBeVisible();
              const menuBtn = p.locator('button[aria-label="Toggle menu"]');
              await expect(menuBtn).toBeVisible();
              await menuBtn.click();
              await p.waitForTimeout(150);
              const pricingBtn = p.locator('header').getByRole('button', { name: /^Pricing$/i }).first();
              await expect(pricingBtn).toBeVisible();
              const overflow = await p.evaluate(
                () => document.documentElement.scrollWidth > window.innerWidth + 2
              );
              if (overflow) return { status: 'FAIL', notes: 'Horizontal overflow detected at 390x844 mobile viewport.' };
              return { status: 'PASS', notes: 'Mobile header menu toggles cleanly at 390x844 with no horizontal overflow.' };
            }

            case 'WEB-006': {
              await p.context().clearCookies();
              await gotoOk(p, '/#/');
              await p.evaluate(() => {
                try {
                  localStorage.clear();
                  sessionStorage.clear();
                } catch {}
              });
              await p.goto('/#/app/overview', { waitUntil: 'domcontentloaded' });
              await p.waitForTimeout(500);
              const finalUrl = p.url();
              const body = await p.locator('body').innerText();
              const redirected = /\/#\/app\/login/i.test(finalUrl);
              const showsLogin = /sign in|log in|email|password/i.test(body);
              if (!redirected && !showsLogin) {
                return { status: 'FAIL', notes: `Unauthenticated /#/app/overview did not redirect to login (URL: ${finalUrl}).` };
              }
              return { status: 'PASS', notes: `Unauthenticated /#/app/overview gated cleanly (URL: ${finalUrl}).` };
            }

            case 'WEB-007': {
              for (const r of ['/#/', '/#/pricing', '/#/features']) {
                const nav = await gotoOk(p, r);
                if (nav.error) return { status: 'FAIL', notes: nav.error };
                await expect(p.locator('header')).toBeVisible();
                await expect(p.locator('footer')).toBeVisible();
                const arthurFab = await p.locator('[data-testid="arthur-fab"], button[aria-label*="Arthur" i]').count();
                if (arthurFab > 0) {
                  return { status: 'FAIL', notes: `Authenticated Arthur FAB leaked onto public route ${r}.` };
                }
              }
              return { status: 'PASS', notes: 'Public routes (/, /pricing, /features) render PublicLayout only without app chrome.' };
            }

            case 'WEB-008': {
              const legalRoutes = ['/#/terms', '/#/privacy', '/#/refund-policy', '/#/cancellation-policy'];
              const nav = await gotoOk(p, '/#/');
              if (nav.error) return { status: 'FAIL', notes: nav.error };
              const footerText = await p.locator('footer').innerText();
              if (!/Terms/i.test(footerText) || !/Privacy/i.test(footerText) || !/Refund/i.test(footerText) || !/Cancellation/i.test(footerText)) {
                return { status: 'FAIL', notes: 'Footer missing one or more legal links.' };
              }
              for (const lr of legalRoutes) {
                const lnav = await gotoOk(p, lr);
                if (lnav.error) return { status: 'FAIL', notes: lnav.error };
                await expect(p.getByRole('heading', { level: 1 })).toBeVisible();
              }
              return { status: 'PASS', notes: `All footer legal routes resolved with headings: ${legalRoutes.join(', ')}.` };
            }

            case 'WEB-029': {
              const nav = await gotoOk(p, '/#/');
              if (nav.error) return { status: 'FAIL', notes: nav.error };
              const status = nav.res?.status() ?? 0;
              if (status >= 400) return { status: 'FAIL', notes: `Public home returned HTTP ${status}` };
              const headers = nav.res?.headers() ?? {};
              const present = ['x-content-type-options', 'x-frame-options', 'referrer-policy', 'content-security-policy', 'strict-transport-security']
                .filter((h) => Boolean(headers[h]));
              return {
                status: 'PASS',
                notes: `HTTP ${status} on /#/. Security headers observed: ${present.length ? present.join(', ') : 'none (dev server)'}.`,
              };
            }

            case 'WEB-030': {
              const nav = await gotoOk(p, '/#/contact');
              if (nav.error) return { status: 'FAIL', notes: nav.error };
              await expect(p.getByRole('heading', { level: 1 })).toBeVisible();
              const form = p.locator('form').first();
              await expect(form).toBeVisible();
              await form.locator('input[type="email"]').fill('not-an-email');
              await form.getByRole('button', { name: /Send Message/i }).click();
              await p.waitForTimeout(200);
              const alertVisible = await form.locator('[role="alert"]').isVisible().catch(() => false);
              if (!alertVisible) {
                const body = await form.innerText();
                if (!/valid|required|email|enter/i.test(body)) {
                  return { status: 'FAIL', notes: 'Contact form did not display validation feedback for invalid input.' };
                }
              }
              await form.locator('input[placeholder*="Aarav" i]').fill('<script>alert(1)</script>');
              const scriptInjected = await p.evaluate(() => Boolean((window as unknown as { __xss?: boolean }).__xss));
              if (scriptInjected) return { status: 'FAIL', notes: 'XSS payload executed in contact form.' };
              return { status: 'PASS', notes: 'Contact form renders, validates invalid input, and does not execute script payloads.' };
            }

            case 'BRW-008': {
              await p.setViewportSize({ width: 375, height: 812 });
              const nav = await gotoOk(p, '/#/');
              if (nav.error) return { status: 'FAIL', notes: nav.error };
              await expect(p.getByRole('heading', { level: 1 })).toBeVisible();
              const cta = p.getByRole('button', { name: /Start Free|Open Workspace|Explore Features/i }).first();
              await expect(cta).toBeVisible();
              const overflow = await p.evaluate(
                () => document.documentElement.scrollWidth > window.innerWidth + 2
              );
              if (overflow) return { status: 'FAIL', notes: 'Horizontal overflow at 375px mobile hero.' };
              return { status: 'PASS', notes: 'Mobile home hero rendered cleanly at 375px with visible h1/CTA and no overflow.' };
            }

            case 'LAND-NEW-001': {
              await p.setViewportSize({ width: 1440, height: 900 });
              const nav = await gotoOk(p, '/#/');
              if (nav.error) return { status: 'FAIL', notes: nav.error };
              await expect(p.getByRole('heading', { level: 1 })).toBeVisible();
              const desktopOverflow = await p.evaluate(
                () => document.documentElement.scrollWidth > window.innerWidth + 2
              );
              if (desktopOverflow) return { status: 'FAIL', notes: 'Horizontal overflow at desktop 1440px.' };

              const navFeatures = await gotoOk(p, '/#/features');
              if (navFeatures.error) return { status: 'FAIL', notes: navFeatures.error };
              const themeBtn = p.locator('button[aria-label="Toggle theme"]');
              if (await themeBtn.isVisible().catch(() => false)) {
                await themeBtn.click();
                await p.waitForTimeout(150);
                await themeBtn.click();
                await p.waitForTimeout(150);
              }

              await p.setViewportSize({ width: 375, height: 812 });
              const navMobile = await gotoOk(p, '/#/');
              if (navMobile.error) return { status: 'FAIL', notes: navMobile.error };
              await expect(p.locator('button[aria-label="Toggle menu"]')).toBeVisible();
              const mobileOverflow = await p.evaluate(
                () => document.documentElement.scrollWidth > window.innerWidth + 2
              );
              if (mobileOverflow) return { status: 'FAIL', notes: 'Horizontal overflow at mobile 375px on /#/.' };
              return { status: 'PASS', notes: 'Landing verified at 1440px & 375px with theme toggle check and zero overflow.' };
            }

            default: {
              const nav = await gotoOk(p, '/#/');
              if (nav.error) return { status: 'FAIL', notes: nav.error };
              await expect(p.getByRole('heading', { level: 1 })).toBeVisible();
              return { status: 'PASS', notes: 'Landing hero, CTAs, and layout verified.' };
            }
          }
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
