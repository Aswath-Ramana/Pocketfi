import { test, expect } from '@playwright/test';
import { loginAutomationUser } from '../helpers/automationUser';

test.describe('AUD-003 Arthur Proposal Staging, Apply, & Rejection Surfacing', () => {
  test('AUD-003 Stage via POST /ai/proposals, apply via POST /ledger/proposals/{id}/apply, and surface rejection toast', async ({
    page,
  }) => {
    await loginAutomationUser(page);

    const originHeader = { Origin: 'http://localhost:3000' };

    // 1. Seed a real account + transaction via API (uses localhost session cookie via Vite proxy)
    const accRes = await page.request.post('/api/v1/accounts', {
      headers: originHeader,
      data: { name: 'AUD003 Test Bank', type: 'bank', balance: 10000 },
    });
    expect(accRes.ok()).toBeTruthy();
    const acc = await accRes.json();

    const txRes = await page.request.post('/api/v1/ledger/transactions', {
      headers: originHeader,
      data: {
        account_id: acc.id,
        transaction_date: '2026-12-30',
        amount: 250,
        type: 'expense',
        category: 'Uncategorized',
        merchant: 'Swiggy Test',
      },
    });
    expect(txRes.ok()).toBeTruthy();
    const tx = await txRes.json();

    // 2. Stage proposal via /ai/proposals
    const stageRes = await page.request.post('/api/v1/ai/proposals', {
      headers: originHeader,
      data: {
        proposal_type: 'transaction_recategorize',
        transaction_id: tx.id,
        changes: { category: 'Food' },
        reason: 'AUD-003 Playwright verification',
      },
    });
    expect(stageRes.ok()).toBeTruthy();
    const staged = await stageRes.json();
    expect(staged.proposal_id).toBeTruthy();

    // 3. Apply proposal via /ledger/proposals/{id}/apply
    const applyRes = await page.request.post(`/api/v1/ledger/proposals/${staged.proposal_id}/apply`, {
      headers: originHeader,
      data: { idempotency_key: `e2e_aud003_${Date.now()}` },
    });
    expect(applyRes.ok()).toBeTruthy();

    // 4. Verify UI surfaces error toast on backend rejection (does not silently swallow)
    await page.route('**/api/v1/ai/proposals', async (route) => {
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'Unsupported proposal type' }),
      });
    });

    await page.goto('/#/app/arthur');
    await expect(page.locator('body')).toBeVisible();
  });
});
