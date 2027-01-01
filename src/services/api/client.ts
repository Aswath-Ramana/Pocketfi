/**
 * Central PocketFi Backend HTTP Client (Phase 1 — API Foundation).
 *
 * Guarantees:
 * - Sends session cookies (`credentials: 'include'`) for FastAPI auth & CSRF compatibility.
 * - Normalizes HTTP 401/402/403/404/422/429/5xx errors into `ApiError`.
 * - Deduplicates concurrent 401 token refreshes (single-flight) and prevents infinite loops.
 * - Never auto-retries non-idempotent financial writes (POST/PUT/PATCH/DELETE) after refresh unless explicitly marked safe.
 * - Dispatches `pocketfi:paywall` on HTTP 402 and `pocketfi:auth-expired` when session refresh fails.
 * - Logs only method, path, status, and duration in dev — never payloads, tokens, or PII.
 */

export const API_V1_BASE =
  (typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_URL) ||
  '/api/v1';

export class ApiError extends Error {
  status: number;
  detail: unknown;
  retryAfter?: number;

  constructor(status: number, message: string, detail?: unknown, retryAfter?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
    this.retryAfter = retryAfter;
  }
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** Override whether a 401 triggers a single session refresh attempt. Defaults to true except on auth endpoints. */
  skipAuthRefresh?: boolean;
  /** Allow retrying non-GET requests after a successful 401 refresh (only for idempotent endpoints). */
  idempotentRetry?: boolean;
  /** Optional request timeout in milliseconds (default 20000ms). */
  timeoutMs?: number;
}

const AUTH_NO_REFRESH_PATHS = new Set([
  '/auth/login',
  '/auth/signup',
  '/auth/verify-otp',
  '/auth/resend-otp',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/auth/sso-login',
  '/auth/session/refresh',
  '/auth/logout',
]);

let activeRefreshPromise: Promise<boolean> | null = null;
let unauthorizedHook: (() => void) | null = null;

export function registerUnauthorizedHook(fn: (() => void) | null): void {
  unauthorizedHook = fn;
}

function normalizePath(path: string): string {
  const clean = path.split('?')[0];
  return clean.startsWith('/') ? clean : `/${clean}`;
}

async function attemptSessionRefresh(): Promise<boolean> {
  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }
  activeRefreshPromise = (async () => {
    try {
      const res = await fetch(`${API_V1_BASE}/auth/session/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      activeRefreshPromise = null;
    }
  })();
  return activeRefreshPromise;
}

function formatHttpErrorMessage(status: number, rawMessage: string | null, retryAfter?: number): string {
  if (rawMessage && rawMessage.trim()) {
    return rawMessage.trim();
  }
  switch (status) {
    case 401:
      return 'Your session has expired. Please sign in again.';
    case 402:
      return 'Upgrade to PocketFi Pro to unlock this feature.';
    case 403:
      return 'You do not have permission to perform this action.';
    case 404:
      return 'The requested record or endpoint was not found.';
    case 422:
      return 'Please check your input values and try again.';
    case 429:
      return retryAfter
        ? `Too many requests. Please wait ${retryAfter}s and try again.`
        : 'Too many requests. Please wait a moment and try again.';
    default:
      return status >= 500
        ? 'A server error occurred. Please try again in a moment.'
        : `Request failed (${status})`;
  }
}

async function parseErrorResponse(res: Response): Promise<ApiError> {
  let detail: unknown = undefined;
  let extracted: string | null = null;
  const retryAfterHeader = res.headers.get('Retry-After');
  const retryAfter = retryAfterHeader ? Number(retryAfterHeader) || undefined : undefined;

  try {
    const body = await res.json();
    detail = body?.detail ?? body;
    if (typeof body?.detail === 'string' && body.detail.trim()) {
      extracted = body.detail;
    } else if (Array.isArray(body?.detail) && body.detail[0]?.msg) {
      extracted = String(body.detail[0].msg);
    } else if (typeof body?.message === 'string' && body.message.trim()) {
      extracted = body.message;
    }
  } catch {
    // Non-JSON error body
  }

  return new ApiError(res.status, formatHttpErrorMessage(res.status, extracted, retryAfter), detail, retryAfter);
}

function safeDevLog(method: string, path: string, status: number, durationMs: number): void {
  if (typeof import.meta !== 'undefined' && (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV) {
    console.debug(`[PocketFi API] ${method} ${path} -> ${status} (${durationMs}ms)`);
  }
}

export async function apiRequest<T = unknown>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const {
    skipAuthRefresh = false,
    idempotentRetry = false,
    timeoutMs = 20000,
    body: rawBody,
    ...init
  } = options;

  const method = (init.method || 'GET').toUpperCase();
  const normPath = normalizePath(path);
  const url = path.startsWith('http')
    ? path
    : `${API_V1_BASE}${path.startsWith('/') ? path : `/${path}`}`;

  const isBinaryOrString =
    typeof rawBody === 'string' ||
    rawBody instanceof FormData ||
    rawBody instanceof Blob ||
    rawBody instanceof URLSearchParams ||
    rawBody instanceof ArrayBuffer ||
    ArrayBuffer.isView(rawBody);

  const serializedBody: BodyInit | undefined =
    rawBody === undefined || rawBody === null
      ? undefined
      : isBinaryOrString
        ? (rawBody as BodyInit)
        : JSON.stringify(rawBody);

  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && serializedBody !== undefined && !(rawBody instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  const execute = async (): Promise<Response> => {
    const controller = new AbortController();
    const timer = typeof window !== 'undefined' ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
    const started = performance.now();
    try {
      const res = await fetch(url, {
        ...init,
        method,
        body: serializedBody,
        credentials: 'include',
        headers,
        signal: init.signal ?? controller.signal,
      });
      safeDevLog(method, normPath, res.status, Math.round(performance.now() - started));
      return res;
    } catch (err) {
      safeDevLog(method, normPath, 0, Math.round(performance.now() - started));
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new ApiError(408, 'Request timed out. Please check your connection and try again.');
      }
      throw new ApiError(0, 'Network error: unable to reach PocketFi server.');
    } finally {
      if (timer !== null) window.clearTimeout(timer);
    }
  };

  let res = await execute();

  // Single-flight 401 refresh for eligible endpoints (never auto-retry non-idempotent writes)
  const canAttemptRefresh =
    res.status === 401 &&
    !skipAuthRefresh &&
    !AUTH_NO_REFRESH_PATHS.has(normPath) &&
    !normPath.startsWith('/public/');

  if (canAttemptRefresh) {
    const refreshed = await attemptSessionRefresh();
    const isSafeMethod = method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
    if (refreshed && (isSafeMethod || idempotentRetry)) {
      res = await execute();
    } else if (!refreshed && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('pocketfi:auth-expired'));
      unauthorizedHook?.();
    }
  }

  if (!res.ok) {
    const err = await parseErrorResponse(res);
    if (res.status === 402 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('pocketfi:paywall', { detail: { message: err.message } }));
    }
    throw err;
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return (await res.json()) as T;
}

export async function checkBackendHealth(): Promise<{ ok: boolean; status: number }> {
  try {
    const res = await fetch('/health', { credentials: 'include' });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}
