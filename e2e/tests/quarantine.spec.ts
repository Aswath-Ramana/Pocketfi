import { test } from '@playwright/test';

test.describe('Quarantined Tests (External / Post-Build Prod Setup) @quarantine', () => {
  test.skip(true, 'Quarantined: requires live Razorpay webhook secret & gateway callback (BL-012..016)');
  test('BL-012..016 Live Razorpay webhook signature & lifecycle @quarantine', async () => {});

  test.skip(true, 'Quarantined: requires live Account Aggregator FIP credentials (AA-001..004)');
  test('AA-001..004 Live Account Aggregator consent & polling @quarantine', async () => {});

  test.skip(true, 'Quarantined: requires non-owner DB role with app.current_user_id session wiring (AUD-001)');
  test('AUD-001 Non-owner Postgres RLS cross-tenant isolation @quarantine', async () => {});
});
