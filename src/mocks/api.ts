import { AdminAuditEntry, AdminUserRow, PocketFiState } from '../types';
import { INITIAL_STATE, MOCK_ADMIN_AUDIT, MOCK_ADMIN_USERS } from './seedData';

const STORAGE_KEY = 'pocketfi_state_v2';
const ADMIN_STORAGE_KEY = 'pocketfi_admin_v1';

export function loadPersistedState(): PocketFiState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_STATE;
    const parsed = JSON.parse(raw) as Partial<PocketFiState>;
    return {
      ...INITIAL_STATE,
      ...parsed,
      profile: {
        ...INITIAL_STATE.profile,
        ...(parsed.profile ?? {}),
        notifications: {
          ...INITIAL_STATE.profile.notifications,
          ...(parsed.profile?.notifications ?? {}),
        },
        consents: {
          ...INITIAL_STATE.profile.consents,
          ...(parsed.profile?.consents ?? {}),
        },
      },
      fireFacts: {
        ...INITIAL_STATE.fireFacts,
        ...(parsed.fireFacts ?? {}),
      },
    };
  } catch {
    return INITIAL_STATE;
  }
}

export function savePersistedState(state: PocketFiState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in restricted frames
  }
}

export function clearPersistedState(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export async function mockDelay(ms = 350): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function computeAdminMetrics(users: AdminUserRow[]) {
  const activePro = users.filter((u) => u.plan === 'pro' && u.status === 'active').length;
  const trialUsers = users.filter((u) => u.status === 'trial').length;
  const suspendedUsers = users.filter((u) => u.status === 'suspended').length;
  const mrr = users.reduce((sum, u) => sum + u.mrrInr, 0);
  return {
    totalUsers: users.length,
    activePro,
    trialUsers,
    suspendedUsers,
    mrrInr: mrr,
    arrInr: mrr * 12,
  };
}

export function saveAdminState(users: AdminUserRow[], auditLog: AdminAuditEntry[]): void {
  try {
    window.localStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify({ users, auditLog }));
  } catch {
    // Ignore storage quota errors in restricted frames
  }
}

export async function fetchAdminSnapshot() {
  await mockDelay(220);
  let users = MOCK_ADMIN_USERS;
  let auditLog: AdminAuditEntry[] = MOCK_ADMIN_AUDIT;
  try {
    const raw = window.localStorage.getItem(ADMIN_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { users?: AdminUserRow[]; auditLog?: AdminAuditEntry[] };
      if (Array.isArray(parsed.users) && parsed.users.length > 0) users = parsed.users;
      if (Array.isArray(parsed.auditLog)) auditLog = parsed.auditLog;
    }
  } catch {
    // Fallback to mock seed data
  }
  return {
    users,
    auditLog,
    metrics: computeAdminMetrics(users),
  };
}
