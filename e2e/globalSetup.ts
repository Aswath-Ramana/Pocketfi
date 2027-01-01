import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium, FullConfig } from '@playwright/test';

const TEST_ROOT = path.resolve(process.cwd(), 'test');
const AUTH_DIR = path.join(TEST_ROOT, '.auth');
const LOGS_DIR = path.join(TEST_ROOT, '.logs');
const CB_PATH = path.join(TEST_ROOT, '.circuit_breaker.json');

function loadEnvTest() {
  const envPath = path.resolve(process.cwd(), '.env.test');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf-8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!process.env[key]) process.env[key] = val;
  }
}

function ensureLocalAccount(email: string, password: string, name: string, isAdmin: boolean): string {
  const backendDir = path.resolve(process.cwd(), 'backend');
  const pythonBin = path.join(backendDir, '.venv', 'bin', 'python');
  const script = `
from app.core.database import SessionLocal
from app.models.user import Profile, DeletedEmail
from app.core.password import hash_password
from app.services.privacy_service import email_hash
import uuid

db = SessionLocal()
try:
    em = ${JSON.stringify(email)}.strip().lower()
    db.query(DeletedEmail).filter(DeletedEmail.email.in_([em, email_hash(em)])).delete(synchronize_session=False)
    p = db.query(Profile).filter(Profile.email == em).first()
    if p is None:
        p = Profile(
            user_id=f"usr_{'admin' if ${isAdmin ? 'True' : 'False'} else 'user'}_{uuid.uuid4().hex[:8]}",
            email=em,
            name=${JSON.stringify(name)},
            password_hash=hash_password(${JSON.stringify(password)}),
            status="active",
            is_admin=${isAdmin ? 'True' : 'False'},
            onboarding_completed=True,
            currency="INR",
            plan_tier="pro" if ${isAdmin ? 'True' : 'False'} else "free",
        )
        db.add(p)
        db.commit()
        print("CREATED", p.user_id)
    else:
        p.password_hash = hash_password(${JSON.stringify(password)})
        p.status = "active"
        if ${isAdmin ? 'True' : 'False'}:
            p.is_admin = True
        db.commit()
        print("EXISTS", p.user_id)
finally:
    db.close()
`;
  return execFileSync(pythonBin, ['-c', script], { cwd: backendDir, encoding: 'utf-8' }).trim();
}

export default async function globalSetup(_config: FullConfig) {
  loadEnvTest();
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  fs.mkdirSync(LOGS_DIR, { recursive: true });
  fs.writeFileSync(
    CB_PATH,
    JSON.stringify({ consecutive401: 0, consecutive429: 0, tripped: false, reason: null }, null, 2)
  );

  const baseUrl = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
  const testEnv = (process.env.TEST_ENV || 'local').toLowerCase();
  const userEmail = process.env.E2E_USER_EMAIL || 'madaswath@icloud.com';
  const userPassword = process.env.E2E_USER_PASSWORD || 'ezk!tpjbtj002';
  const adminEmail = process.env.E2E_ADMIN_EMAIL || 'support@pocketfi.in';
  const adminPassword = process.env.E2E_ADMIN_PASSWORD || 'ezk!tpjbtj002';

  let userDbStatus = 'prod';
  let adminDbStatus = 'prod';
  if (testEnv === 'local') {
    userDbStatus = ensureLocalAccount(userEmail, userPassword, 'Aswath', false);
    adminDbStatus = ensureLocalAccount(adminEmail, adminPassword, 'PocketFi Admin', true);
  }

  const browser = await chromium.launch();
  try {
    // 1. Standard User session -> test/.auth/user.json
    const userCtx = await browser.newContext({ baseURL: baseUrl });
    const userRes = await userCtx.request.post('/api/v1/auth/login', {
      headers: { Origin: baseUrl },
      data: { email: userEmail, password: userPassword },
    });
    if (!userRes.ok()) {
      throw new Error(`User login failed (${userRes.status()}): ${await userRes.text()}`);
    }
    const userMeRes = await userCtx.request.get('/api/v1/auth/me', {
      headers: { Origin: baseUrl },
    });
    const userMe = userMeRes.ok() ? await userMeRes.json() : null;
    await userCtx.storageState({ path: path.join(AUTH_DIR, 'user.json') });
    await userCtx.close();

    // 2. Admin User session -> test/.auth/admin.json
    const adminCtx = await browser.newContext({ baseURL: baseUrl });
    const adminRes = await adminCtx.request.post('/api/v1/auth/login', {
      headers: { Origin: baseUrl },
      data: { email: adminEmail, password: adminPassword },
    });
    if (!adminRes.ok()) {
      throw new Error(`Admin login failed (${adminRes.status()}): ${await adminRes.text()}`);
    }
    const adminMeRes = await adminCtx.request.get('/api/v1/auth/me', {
      headers: { Origin: baseUrl },
    });
    const adminMe = adminMeRes.ok() ? await adminMeRes.json() : null;
    await adminCtx.storageState({ path: path.join(AUTH_DIR, 'admin.json') });
    await adminCtx.close();

    const authStatus = {
      timestamp: new Date().toISOString(),
      testEnv,
      baseUrl,
      standardUser: {
        email: userEmail,
        dbStatus: userDbStatus,
        meStatus: userMeRes.status(),
        userId: userMe?.user_id || userMe?.id || null,
        isAdmin: Boolean(userMe?.is_admin),
        storageState: 'test/.auth/user.json',
      },
      adminUser: {
        email: adminEmail,
        dbStatus: adminDbStatus,
        meStatus: adminMeRes.status(),
        userId: adminMe?.user_id || adminMe?.id || null,
        isAdmin: Boolean(adminMe?.is_admin),
        storageState: 'test/.auth/admin.json',
      },
    };
    fs.writeFileSync(path.join(AUTH_DIR, 'status.json'), JSON.stringify(authStatus, null, 2));
  } finally {
    await browser.close();
  }
}
