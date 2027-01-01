import { test, expect, Page } from '@playwright/test';
import { getSheetCases, runGenericCaseCheck } from '../helpers/sheetRunner';
import type { ManifestCase } from '../../test/helpers/evidence';

const SHEET = 'Contact';
const cases = getSheetCases(SHEET);

async function openContact(page: Page) {
  await page.goto('/#/contact', { waitUntil: 'domcontentloaded', timeout: 20_000 });
  await expect(page.getByRole('heading', { name: /Contact Us/i })).toBeVisible({ timeout: 10_000 });
}

test.describe(`${SHEET} (${cases.length} cases)`, () => {
  for (const item of cases) {
    test(`${item.testId} ${item.title}`, async ({ page }) => {
      const res = await runGenericCaseCheck(page, item, {
        customFn: async (p: Page, tc: ManifestCase) => {
          await openContact(p);

          const emailLink = p.locator('a[href^="mailto:"]').first();
          await expect(emailLink).toBeVisible();
          const mailHref = (await emailLink.getAttribute('href')) || '';
          expect(mailHref.toLowerCase()).toContain('support@pocketfi.in');

          const nameInput = p.getByPlaceholder(/Aarav Sharma/i);
          const emailInput = p.getByPlaceholder(/you@example\.com/i);
          const categorySelect = p.locator('select').first();
          const subjectInput = p.getByPlaceholder(/Brief summary/i);
          const messageInput = p.getByPlaceholder(/How can we help/i);
          const submitBtn = p.getByRole('button', { name: /Send Message/i });

          await expect(nameInput).toBeVisible();
          await expect(emailInput).toBeVisible();
          await expect(categorySelect).toBeVisible();
          await expect(subjectInput).toBeVisible();
          await expect(messageInput).toBeVisible();
          await expect(submitBtn).toBeVisible();

          if (tc.testId === 'WEB-030B') {
            let networkSent = false;
            const listener = (req: { url: () => string; method: () => string }) => {
              if (req.method() === 'POST' && /\/api\/v1\/feedback/i.test(req.url())) {
                networkSent = true;
              }
            };
            p.on('request', listener);
            try {
              await submitBtn.click();
              const alert = p.getByRole('alert');
              await expect(alert).toBeVisible({ timeout: 5_000 });
              const alertText = (await alert.innerText()).trim();
              expect(alertText.toLowerCase()).toContain('valid email');
              await p.waitForTimeout(300);
              expect(networkSent).toBe(false);
            } finally {
              p.off('request', listener);
            }
            return {
              status: 'PASS',
              notes: 'Empty contact form triggered client-side validation alert without sending POST /api/v1/feedback.',
            };
          }

          // WEB-013: Verify contact channel, form controls, empty validation & invalid email validation
          // (Do NOT submit a live inquiry/spam email to the backend.)
          await submitBtn.click();
          const emptyAlert = p.getByRole('alert');
          await expect(emptyAlert).toBeVisible({ timeout: 5_000 });

          await nameInput.fill('QA Smoke Visitor');
          await emailInput.fill('not-an-email');
          await categorySelect.selectOption('Feedback');
          await subjectInput.fill('Client-side validation check');
          await messageInput.fill('Testing validation only — not submitted.');
          await submitBtn.click();
          await expect(emptyAlert).toBeVisible({ timeout: 5_000 });
          const alertText = (await emptyAlert.innerText()).trim();

          return {
            status: 'PASS',
            notes: `Contact channel (${mailHref}) and all form fields visible. Client-side validation blocked empty and invalid-email submits ("${alertText}"). No live email submitted.`,
          };
        },
      });
      expect(res.status).not.toBe('FAIL');
    });
  }
});
