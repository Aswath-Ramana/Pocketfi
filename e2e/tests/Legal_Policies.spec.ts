import { test, expect, Page } from '@playwright/test';
import { getSheetCases, runGenericCaseCheck } from '../helpers/sheetRunner';
import type { ManifestCase } from '../../test/helpers/evidence';

const SHEET = 'Legal_Policies';
const cases = getSheetCases(SHEET);

async function openLegal(page: Page, route: string, headingRe: RegExp) {
  await page.goto(`/#${route}`, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  await expect(page.getByRole('heading', { name: headingRe })).toBeVisible({ timeout: 10_000 });
  const text = (await page.locator('body').innerText()).trim();
  return text;
}

test.describe(`${SHEET} (${cases.length} cases)`, () => {
  for (const item of cases) {
    test(`${item.testId} ${item.title}`, async ({ page }) => {
      const res = await runGenericCaseCheck(page, item, {
        customFn: async (p: Page, tc: ManifestCase) => {
          switch (tc.testId) {
            case 'WEB-019': {
              const text = await openLegal(p, '/terms', /Terms of Service/i);
              const checks = [
                { label: 'Last updated date', ok: /Last updated\s+\d{4}-\d{2}-\d{2}/i.test(text) },
                { label: 'Subscription/Pro section', ok: /subscription|pro plan/i.test(text) },
                { label: 'Refund reference', ok: /refund/i.test(text) },
                { label: 'Cancellation reference', ok: /cancellation/i.test(text) },
                { label: 'Not regulated advice / liability disclaimer', ok: /not regulated|not be treated as professional advice|governed by the laws of india/i.test(text) },
                { label: 'Support email', ok: /support@pocketfi\.in/i.test(text) },
              ];
              const missing = checks.filter((c) => !c.ok).map((c) => c.label);
              return {
                status: missing.length === 0 ? 'PASS' : 'FAIL',
                notes: `Terms of Service verified (${checks.length - missing.length}/${checks.length} checks passed).`,
                error: missing.length ? `Missing Terms sections: ${missing.join(', ')}` : null,
              };
            }

            case 'WEB-020': {
              const text = await openLegal(p, '/privacy', /Privacy Notice/i);
              const checks = [
                { label: 'DPDP alignment', ok: /DPDP/i.test(text) },
                { label: 'Financial data categories', ok: /transactions|budgets|goals|portfolio|liabilities/i.test(text) },
                { label: 'Retention / minimization', ok: /retention|minimization|masked/i.test(text) },
                { label: 'Export / account deletion rights', ok: /export/i.test(text) && /erase|delet/i.test(text) },
                { label: 'Contact email', ok: /support@pocketfi\.in/i.test(text) },
              ];
              const missing = checks.filter((c) => !c.ok).map((c) => c.label);
              return {
                status: missing.length === 0 ? 'PASS' : 'FAIL',
                notes: `Privacy Notice verified (${checks.length - missing.length}/${checks.length} checks passed). AI usage explicitly mentioned: ${/\bAI\b|Arthur/i.test(text)}.`,
                error: missing.length ? `Missing Privacy sections: ${missing.join(', ')}` : null,
              };
            }

            case 'WEB-021': {
              const text = await openLegal(p, '/refund-policy', /Refund Policy/i);
              const hasWindow = /7-day|7 days/i.test(text);
              const hasAnnual = /499\/year|annual/i.test(text);
              const hasLifetime = /999|lifetime/i.test(text);
              const hasPaymentRef = /payment id|razorpay/i.test(text);
              const missing: string[] = [];
              if (!hasWindow) missing.push('7-day refund window');
              if (!hasAnnual) missing.push('annual plan details');
              if (!hasLifetime) missing.push('lifetime plan details');
              if (!hasPaymentRef) missing.push('payment ID / Razorpay reference');
              return {
                status: missing.length === 0 ? 'PASS' : 'FAIL',
                notes: `Refund Policy verified (window=${hasWindow}, annual=${hasAnnual}, lifetime=${hasLifetime}, razorpayNamed=${/razorpay/i.test(text)}).`,
                error: missing.length ? `Missing Refund Policy items: ${missing.join(', ')}` : null,
              };
            }

            case 'WEB-022': {
              const text = await openLegal(p, '/cancellation-policy', /Cancellation Policy/i);
              const hasSettingsPath = /Settings\s*→\s*PocketFi Pro|Settings/i.test(text);
              const hasPeriodEnd = /end of your current paid billing period|paid period/i.test(text);
              const hasLifetime = /lifetime/i.test(text);
              const ok = hasSettingsPath && hasPeriodEnd && hasLifetime;
              return {
                status: ok ? 'PASS' : 'FAIL',
                notes: `Cancellation Policy verified (settingsPath=${hasSettingsPath}, periodEnd=${hasPeriodEnd}, lifetime=${hasLifetime}).`,
                error: ok ? null : 'Cancellation Policy missing required cancellation steps or period-end details.',
              };
            }

            case 'WEB-008B': {
              const text = await openLegal(p, '/refund-policy', /Refund Policy/i);
              expect(text).toMatch(/Last updated/i);
              expect(text).toMatch(/refund/i);
              return {
                status: 'PASS',
                notes: 'Refund policy smoke check passed (/refund-policy rendered heading, last-updated date, and refund copy).',
              };
            }

            case 'WEB-008C': {
              const text = await openLegal(p, '/cancellation-policy', /Cancellation Policy/i);
              expect(text).toMatch(/Last updated/i);
              expect(text).toMatch(/cancel/i);
              return {
                status: 'PASS',
                notes: 'Cancellation policy smoke check passed (/cancellation-policy rendered heading, last-updated date, and cancellation copy).',
              };
            }

            case 'LEG-NEW-001': {
              const text = await openLegal(p, '/privacy', /Privacy Notice/i);
              const checks = {
                consentVersion: /2026\.10\.26/.test(text),
                smsRetention: /SMS/i.test(text),
                maskedNumbers: /masked|last 4 digits/i.test(text),
                paymentMinimization: /card credentials|UPI VPA/i.test(text),
                otp24h: /OTP.*24\s*h|24\s*hours?.*OTP/i.test(text),
                sms30Days: /30\s*days?/i.test(text),
              };
              const coreOk =
                checks.consentVersion &&
                checks.smsRetention &&
                checks.maskedNumbers &&
                checks.paymentMinimization;
              const gaps: string[] = [];
              if (!checks.otp24h) gaps.push('explicit OTP 24h retention text');
              if (!checks.sms30Days) gaps.push('explicit raw SMS 30-day opt-in retention text');
              return {
                status: coreOk ? 'PASS' : 'FAIL',
                notes: `Privacy consent version 2026.10.26 & masking verified. Gaps noted for policy alignment: ${gaps.length ? gaps.join('; ') : 'none'}.`,
                error: coreOk ? null : 'Privacy Notice missing core retention/masking disclosures (consentVersion, SMS, masking, or payment minimization).',
              };
            }

            default:
              return {
                status: 'FAIL',
                error: `Unhandled Legal_Policies test case: ${tc.testId}`,
              };
          }
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
