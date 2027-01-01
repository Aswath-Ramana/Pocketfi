import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Cookie, Page } from '@playwright/test';

export const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
export const API_BASE_URL = process.env.API_BASE_URL || 'http://127.0.0.1:8000/api/v1';
export const SCREENSHOT_DIR = path.resolve(process.cwd(), 'test result', 'screenshots');
const SESSION_CACHE_FILE = path.resolve(process.cwd(), 'test result', '.auth-session.json');

export interface AutomationCredentials {
  email: string;
  password: string;
  name: string;
}

interface CachedSession {
  creds: AutomationCredentials;
  cookies: Cookie[];
}

let cachedUser: AutomationCredentials | null = null;
let cachedCookies: Cookie[] | null = null;

export function ensureScreenshotDir(): void {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

export async function captureCaseScreenshot(page: Page, tcId: string): Promise<string> {
  ensureScreenshotDir();
  const target = path.join(SCREENSHOT_DIR, `${tcId}.png`);
  await page.waitForTimeout(250);
  await page.screenshot({ path: target, fullPage: true });
  return target;
}

function readCachedSession(): CachedSession | null {
  try {
    if (!fs.existsSync(SESSION_CACHE_FILE)) return null;
    const raw = fs.readFileSync(SESSION_CACHE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as CachedSession;
    if (parsed?.creds?.email && Array.isArray(parsed.cookies) && parsed.cookies.length > 0) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedSession(session: CachedSession): void {
  try {
    fs.mkdirSync(path.dirname(SESSION_CACHE_FILE), { recursive: true });
    fs.writeFileSync(SESSION_CACHE_FILE, JSON.stringify(session, null, 2));
  } catch {
    // Non-fatal
  }
}

/**
 * Provision a verified automation user for localhost (via backend/.venv Python DB helper)
 * or reuse E2E_USER_EMAIL / E2E_USER_PASSWORD when configured.
 */
export async function getOrCreateAutomationUser(): Promise<AutomationCredentials> {
  if (cachedUser) return cachedUser;

  const existingSession = readCachedSession();
  if (existingSession) {
    cachedUser = existingSession.creds;
    cachedCookies = existingSession.cookies;
    return cachedUser;
  }

  if (process.env.E2E_USER_EMAIL && process.env.E2E_USER_PASSWORD) {
    cachedUser = {
      email: process.env.E2E_USER_EMAIL,
      password: process.env.E2E_USER_PASSWORD,
      name: process.env.E2E_USER_NAME || 'PocketFi E2E User',
    };
    return cachedUser;
  }

  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const email = `e2e.auto.${stamp}@pocketfi.local`;
  const password = `PocketFi!E2E#${stamp}`;
  const name = 'Automation E2E User';

  // Provision & mark verified directly in local dev DB so email SMTP is not a blocker
  const backendDir = path.resolve(process.cwd(), 'backend');
  const pythonBin = path.join(backendDir, '.venv', 'bin', 'python');
  const script = `
from app.core.database import SessionLocal
from app.models.user import Profile
from app.core.password import hash_password
import uuid

db = SessionLocal()
try:
    email = ${JSON.stringify(email)}
    existing = db.query(Profile).filter(Profile.email == email).first()
    if not existing:
        p = Profile(
            user_id=f"usr_e2e_{uuid.uuid4().hex[:10]}",
            email=email,
            name=${JSON.stringify(name)},
            password_hash=hash_password(${JSON.stringify(password)}),
            status="active",
            is_admin=False,
            onboarding_completed=True,
            currency="INR",
            plan_tier="free",
        )
        db.add(p)
        db.commit()
finally:
    db.close()
`;
  execFileSync(pythonBin, ['-c', script], { cwd: backendDir, stdio: 'pipe' });

  cachedUser = { email, password, name };
  return cachedUser;
}

/**
 * Authenticate via POST /api/v1/auth/login (through Vite proxy on localhost:3000)
 * and cache cookies so repeated tests don't trigger 429 rate limits or Clerk races.
 */
export async function loginAutomationUser(page: Page): Promise<AutomationCredentials> {
  const creds = await getOrCreateAutomationUser();

  if (cachedCookies && cachedCookies.length > 0) {
    await page.context().addCookies(cachedCookies);
    // Quick sanity check that cached session is still valid
    const meRes = await page.request.get('/api/v1/auth/me');
    if (meRes.ok()) {
      return creds;
    }
    cachedCookies = null;
  }

  // Hit Vite origin once so cookies attach cleanly to localhost:3000
  const res = await page.request.post('/api/v1/auth/login', {
    data: { email: creds.email, password: creds.password },
  });
  if (!res.ok()) {
    throw new Error(`API login failed with HTTP ${res.status()}: ${await res.text()}`);
  }

  const cookies = await page.context().cookies();
  cachedCookies = cookies;
  writeCachedSession({ creds, cookies });
  return creds;
}
