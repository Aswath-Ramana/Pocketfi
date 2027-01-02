import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Account,
  ArthurMessage,
  AssetHolding,
  BudgetCategory,
  CategoryDef,
  DataViewMode,
  DensityMode,
  ExemptRule,
  FeedbackEntry,
  FireFacts,
  Goal,
  ImportRecord,
  Liability,
  OfflineQueueItem,
  PlanEntitlements,
  PocketFiState,
  RecurringEntry,
  RoutePath,
  TextSize,
  ThemeMode,
  Transaction,
  UserProfile,
} from '../types';
import { INITIAL_STATE } from '../mocks/seedData';
import { PUBLIC_CALC_META } from '../mocks/marketingData';
import { buildAdminDemoWorkspace } from '../mocks/demoWorkspace';
import {
  authApi,
  billingEngagementApi,
  getEntitlementsForTier,
  ledgerAccountsApi,
  portfolioGoalsApi,
} from '../services/api';
import { bootstrapSession, logoutSession } from '../services/session';
import { fetchBillingStatus } from '../services/billing';
import { trackEvent, trackVirtualPageView } from '../utils/analytics';
import { apiRequest, registerUnauthorizedHook } from '../services/api/client';
import { ENDPOINTS } from '../services/api/endpoints';
import { mapProfileFromApi } from '../services/api/mappers';
import {
  assessBetaLocalData,
  BetaMigrationAssessment,
  ensureBetaBackup,
  migrateBetaDataToAccount,
} from '../services/betaMigration';
import { flushOfflineQueue, getOfflineQueueItems } from '../services/offlineQueue';
import { applyTxBalanceDelta } from '../utils/finance';
import { todayISO } from '../utils/format';

export interface ToastItem {
  id: string;
  title: string;
  detail?: string;
  tone: 'success' | 'error' | 'neutral';
}

interface ParsedRoute {
  path: RoutePath;
  hash: string;
}

const STATIC_VALID_PATHS = new Set<string>([
  '/',
  '/pricing',
  '/features',
  '/security',
  '/about',
  '/contact',
  '/faq',
  '/terms',
  '/privacy',
  '/refund-policy',
  '/cancellation-policy',
  '/tools',
  '/learn',
  '/app/overview',
  '/app/assets',
  '/app/ledger',
  '/app/budget',
  '/app/goals',
  '/app/fire',
  '/app/arthur',
  '/app/import',
  '/app/calculators',
  '/app/learning',
  '/app/settings',
  '/app/feedback',
  '/app/help',
  '/app/admin',
  '/app/login',
  '/app/signup',
  '/app/onboarding',
  '/app/sso/callback',
  '/app/billing/success',
  '/app/billing/failure',
  '/app/billing/pending',
  ...PUBLIC_CALC_META.map((c) => `/tools/${c.slug}`),
]);

function parseLocationHash(): ParsedRoute {
  const raw = window.location.hash.replace(/^#/, '');
  if (!raw) {
    // Support OAuth/Clerk redirect callbacks that land on pathname /app/sso/callback without '#'
    const pathname = (window.location.pathname || '').replace(/\/+$/, '');
    if (pathname === '/app/sso/callback') {
      return { path: '/app/sso/callback', hash: '' };
    }
    return { path: '/', hash: '' };
  }
  const [pathPart, anchorPart] = raw.split('#');
  const [cleanPathRaw, queryPart] = pathPart.split('?');
  const cleanPath = cleanPathRaw || '/';
  const rawNormalized = cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`;
  const normalized = rawNormalized === '/refund' ? '/refund-policy' : rawNormalized;
  const queryParams = queryPart ? new URLSearchParams(queryPart) : null;
  const queryTab = queryParams?.get('tab') ?? queryParams?.get('view') ?? '';
  const resolvedHash = anchorPart || queryTab;
  if (STATIC_VALID_PATHS.has(normalized)) {
    return { path: normalized as RoutePath, hash: resolvedHash };
  }
  if (normalized.startsWith('/learn/') && normalized.length > '/learn/'.length) {
    return { path: normalized as RoutePath, hash: resolvedHash };
  }
  return { path: '/app/overview', hash: '' };
}

interface PocketFiContextValue {
  state: PocketFiState;
  stateRef: React.MutableRefObject<PocketFiState>;
  route: ParsedRoute;
  navigate: (path: RoutePath, hash?: string) => void;
  dataViewMode: DataViewMode;
  refreshData: () => Promise<void>;
  setDataViewMode: (mode: DataViewMode) => void;
  toasts: ToastItem[];
  pushToast: (title: string, detail?: string, tone?: 'success' | 'error' | 'neutral') => void;
  dismissToast: (id: string) => void;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  quickAddOpen: boolean;
  setQuickAddOpen: (open: boolean) => void;
  globalModal: 'add_tx' | 'sms_parser' | 'add_asset' | 'add_goal' | null;
  setGlobalModal: (m: 'add_tx' | 'sms_parser' | 'add_asset' | 'add_goal' | null) => void;

  // Entitlements & Paywall
  entitlements: PlanEntitlements;
  paywallReason: string | null;
  openPaywall: (reason: string) => void;
  closePaywall: () => void;

  // Offline Sync Banner
  isOffline: boolean;
  setSimulatedOffline: (offline: boolean) => void;
  offlineQueue: OfflineQueueItem[];
  retryOfflineQueue: () => void;

  // Public calculator conversion prompt
  hasUsedPublicCalc: boolean;
  markPublicCalcUsed: () => void;

  // Theme & preferences
  setTheme: (theme: ThemeMode) => void;
  setDensity: (density: DensityMode) => void;
  setTextSize: (size: TextSize) => void;
  updateProfile: (patch: Partial<UserProfile>) => void;
  togglePrivacyMask: () => void;

  // Accounts
  upsertAccount: (account: Account) => void;
  deleteAccount: (id: string) => void;

  // Assets & Liabilities
  upsertAsset: (asset: AssetHolding) => void;
  deleteAsset: (id: string) => void;
  upsertLiability: (liability: Liability) => void;
  deleteLiability: (id: string) => void;

  // Transactions
  upsertTransaction: (tx: Transaction) => void;
  deleteTransaction: (id: string) => void;
  bulkAddTransactions: (txs: Transaction[], importRec: ImportRecord) => void;
  bulkAddAssets: (holdings: AssetHolding[], importRec: ImportRecord) => void;
  reviewedTxIds: Set<string>;
  toggleTransactionReviewed: (id: string) => void;
  markTransactionsReviewed: (ids: string[]) => void;

  // Budgets & Goals & FIRE
  upsertBudget: (budget: BudgetCategory) => void;
  deleteBudget: (id: string) => void;
  upsertGoal: (goal: Goal) => void;
  deleteGoal: (id: string) => void;
  updateFireFacts: (patch: Partial<FireFacts>) => void;

  // Settings taxonomy
  upsertCategory: (cat: CategoryDef) => void;
  deleteCategory: (id: string) => void;
  upsertRecurring: (rec: RecurringEntry) => void;
  deleteRecurring: (id: string) => void;
  upsertExemptRule: (rule: ExemptRule) => void;
  deleteExemptRule: (id: string) => void;

  // Arthur AI
  sendArthurPrompt: (prompt: string, tone?: 'analyst' | 'coach') => void;
  resolveProposal: (messageId: string, proposalId: string, decision: 'approved' | 'rejected') => void;
  clearArthurChat: () => void;

  // Academy, Feedback, Notifications, Engagement
  toggleLessonComplete: (lessonId: string) => void;
  submitFeedback: (entry: Omit<FeedbackEntry, 'id' | 'createdAt' | 'status'>) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  completeDailyCheckIn: () => void;
  toggleWeeklyQuest: (questId: string) => void;

  // Auth / Onboarding / Reset
  authBootstrapped: boolean;
  betaAssessment: BetaMigrationAssessment | null;
  runBetaMigration: () => Promise<void>;
  dismissBetaMigration: () => void;
  isDemoPreview: boolean;
  setDemoPreview: (enabled: boolean) => void;
  setAuthenticated: (auth: boolean) => void;
  completeOnboarding: (patch: Partial<UserProfile>, firePatch?: Partial<FireFacts>, goalsToAdd?: Goal[]) => void;
  resetDemoData: () => void;
  eraseAllUserData: () => void;
}

const UI_PREFS_KEY = 'pocketfi_ui_prefs_v1';

function loadUiPrefs(): Pick<PocketFiState, 'theme' | 'density' | 'textSize'> & { privacyMasked: boolean } {
  try {
    const raw = localStorage.getItem(UI_PREFS_KEY);
    const explicitPrivacy = localStorage.getItem('pf_privacy_mode');
    if (!raw) {
      return {
        theme: 'dark',
        density: 'cozy',
        textSize: 'normal',
        privacyMasked: explicitPrivacy === 'true',
      };
    }
    const p = JSON.parse(raw);
    return {
      theme: p.theme ?? 'dark',
      density: p.density ?? 'cozy',
      textSize: p.textSize ?? 'normal',
      privacyMasked: explicitPrivacy !== null ? explicitPrivacy === 'true' : Boolean(p.privacyMasked),
    };
  } catch {
    return { theme: 'dark', density: 'cozy', textSize: 'normal', privacyMasked: false };
  }
}

function buildEmptyState(): PocketFiState {
  const { theme, density, textSize, privacyMasked } = loadUiPrefs();
  return {
    ...INITIAL_STATE,
    theme,
    density,
    textSize,
    profile: {
      ...INITIAL_STATE.profile,
      privacyMasked,
      role: 'user',
      planTier: 'free',
      subscriptionRenewsAt: '',
      dailyStreak: 0,
      lastCheckInDate: '',
    },
    authenticated: false,
    onboardingComplete: false,
    weeklyQuestDone: {},
    accounts: [],
    assets: [],
    liabilities: [],
    transactions: [],
    budgets: [],
    goals: [],
    recurring: [],
    imports: [],
    arthurMessages: [],
    notifications: [],
    feedback: [],
  };
}

const PocketFiContext = createContext<PocketFiContextValue | null>(null);

export function PocketFiProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<PocketFiState>(() => buildEmptyState());
  const stateRef = useRef<PocketFiState>(state);
  stateRef.current = state;
  const [authBootstrapped, setAuthBootstrapped] = useState(false);
  const [betaAssessment, setBetaAssessment] = useState<BetaMigrationAssessment | null>(null);
  const [isDemoPreview, setIsDemoPreview] = useState(false);

  const [route, setRoute] = useState<ParsedRoute>(() => parseLocationHash());
  const [dataViewMode, setDataViewMode] = useState<DataViewMode>('ready');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [commandOpen, setCommandOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [globalModal, setGlobalModal] = useState<'add_tx' | 'sms_parser' | 'add_asset' | 'add_goal' | null>(null);
  const [paywallReason, setPaywallReason] = useState<string | null>(null);
  const [browserOffline, setBrowserOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueueItem[]>(() => getOfflineQueueItems());
  const [hasUsedPublicCalc, setHasUsedPublicCalc] = useState(false);

  const reviewedStorageKey = `pf_reviewed_txs_${(state.profile.email || 'local').toLowerCase()}`;
  const [reviewedTxList, setReviewedTxList] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('pf_reviewed_txs_local');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(reviewedStorageKey);
      if (raw) setReviewedTxList(JSON.parse(raw) as string[]);
    } catch {
      // Non-fatal
    }
  }, [reviewedStorageKey]);

  const persistReviewed = useCallback(
    (next: string[]) => {
      try {
        localStorage.setItem(reviewedStorageKey, JSON.stringify(next));
      } catch {
        // Non-fatal
      }
    },
    [reviewedStorageKey]
  );

  const reviewedTxIds = useMemo(() => new Set(reviewedTxList), [reviewedTxList]);

  const toggleTransactionReviewed = useCallback(
    (id: string) => {
      setReviewedTxList((prev) => {
        const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
        persistReviewed(next);
        return next;
      });
    },
    [persistReviewed]
  );

  const markTransactionsReviewed = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      setReviewedTxList((prev) => {
        const merged = Array.from(new Set([...prev, ...ids]));
        persistReviewed(merged);
        return merged;
      });
    },
    [persistReviewed]
  );

  const isOffline = browserOffline || simulatedOffline;
  const entitlements = useMemo(
    () => getEntitlementsForTier(state.profile.planTier),
    [state.profile.planTier]
  );

  // Hydrate authenticated user + live backend data on startup
  const hydrateFromBackend = useCallback(async () => {
    const [
      accRes,
      txRes,
      assetRes,
      liabRes,
      goalRes,
      budgetRes,
      catRes,
      recRes,
      exemptRes,
      fireRes,
      billingRes,
    ] = await Promise.allSettled([
      ledgerAccountsApi.listAccounts(),
      ledgerAccountsApi.listTransactions(),
      portfolioGoalsApi.listAssets(),
      portfolioGoalsApi.listLiabilities(),
      portfolioGoalsApi.listGoals(),
      portfolioGoalsApi.listBudgets(),
      ledgerAccountsApi.listCategories(),
      ledgerAccountsApi.listRecurring(),
      ledgerAccountsApi.listExemptRules(),
      portfolioGoalsApi.fetchFireFacts(),
      fetchBillingStatus(),
    ]);

    const billingVal = billingRes.status === 'fulfilled' ? billingRes.value : null;
    const rawTier = (billingVal?.plan_tier ?? '').toLowerCase();
    const syncedTier: 'free' | 'pro' | null = billingVal
      ? rawTier && rawTier !== 'free'
        ? 'pro'
        : 'free'
      : null;
    const arthurMeter = (billingVal as unknown as { entitlements?: { meters?: { arthur_ai?: { used?: number; limit?: number } } } })
      ?.entitlements?.meters?.arthur_ai;

    setState((s) => ({
      ...s,
      profile: syncedTier ? { ...s.profile, planTier: syncedTier } : s.profile,
      arthurQuotaUsed: typeof arthurMeter?.used === 'number' ? arthurMeter.used : s.arthurQuotaUsed,
      arthurQuotaLimit: typeof arthurMeter?.limit === 'number' && arthurMeter.limit > 0
        ? arthurMeter.limit
        : syncedTier
          ? getEntitlementsForTier(syncedTier).arthurMonthlyLimit
          : s.arthurQuotaLimit,
      accounts: accRes.status === 'fulfilled' ? accRes.value : s.accounts,
      transactions: txRes.status === 'fulfilled' ? txRes.value : s.transactions,
      assets: assetRes.status === 'fulfilled' ? assetRes.value : s.assets,
      liabilities: liabRes.status === 'fulfilled' ? liabRes.value : s.liabilities,
      goals: goalRes.status === 'fulfilled' ? goalRes.value : s.goals,
      budgets: budgetRes.status === 'fulfilled' ? budgetRes.value : s.budgets,
      categories: catRes.status === 'fulfilled' && catRes.value.length > 0 ? catRes.value : s.categories,
      recurring: recRes.status === 'fulfilled' ? recRes.value : s.recurring,
      exemptRules: exemptRes.status === 'fulfilled' ? exemptRes.value : s.exemptRules,
      fireFacts: fireRes.status === 'fulfilled' ? { ...s.fireFacts, ...fireRes.value } : s.fireFacts,
    }));
  }, []);

  useEffect(() => {
    ensureBetaBackup();
    registerUnauthorizedHook(() => {
      setState((s) => ({ ...s, authenticated: false }));
    });
    let cancelled = false;
    bootstrapSession()
      .then((profile) => {
        if (cancelled) return;
        if (profile && profile.user_id) {
          const mappedProfile = mapProfileFromApi(profile as unknown as Record<string, unknown>);
          setState((s) => ({
            ...s,
            authenticated: true,
            onboardingComplete: Boolean(profile.onboarding_completed ?? true),
            profile: { ...s.profile, ...mappedProfile },
          }));
          const assessment = assessBetaLocalData();
          if (assessment.hasBetaData && !assessment.alreadyMigrated) {
            setBetaAssessment(assessment);
          }
          void hydrateFromBackend();
        }
      })
      .finally(() => {
        if (!cancelled) setAuthBootstrapped(true);
      });
    return () => {
      cancelled = true;
    };
  }, [hydrateFromBackend]);

  // Sync online/offline browser events & flush offline queue
  useEffect(() => {
    const onOnline = () => {
      setBrowserOffline(false);
      void flushOfflineQueue().then(({ remaining }) => setOfflineQueue(remaining));
    };
    const onOffline = () => setBrowserOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Persist ONLY UI preferences (never overwrite pocketfi_state_v2 beta data)
  useEffect(() => {
    try {
      localStorage.setItem(
        UI_PREFS_KEY,
        JSON.stringify({
          theme: state.theme,
          density: state.density,
          textSize: state.textSize,
          privacyMasked: state.profile.privacyMasked,
        })
      );
    } catch {
      // Non-fatal
    }
  }, [state.theme, state.density, state.textSize, state.profile.privacyMasked]);

  // Apply theme mode to <html>
  useEffect(() => {
    const apply = () => {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const shouldDark = state.theme === 'dark' || (state.theme === 'system' && prefersDark);
      document.documentElement.classList.toggle('dark', shouldDark);
    };
    apply();
    if (state.theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
  }, [state.theme]);

  // Apply text size attribute
  useEffect(() => {
    document.documentElement.setAttribute('data-text-size', state.textSize);
  }, [state.textSize]);

  // Sync hash routing (also listen to popstate to prevent Back-navigation lag/flash)
  useEffect(() => {
    trackVirtualPageView();
    const onHash = () => {
      setRoute(parseLocationHash());
      trackVirtualPageView();
    };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('popstate', onHash);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('popstate', onHash);
    };
  }, []);

  // Global Cmd/Ctrl + K shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setCommandOpen(false);
        setQuickAddOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const navigate = useCallback((path: RoutePath, hash = '') => {
    const nextHash = hash
      ? path === '/app/assets' || path === '/app/admin' || path === '/app/settings'
        ? `#${path}?tab=${encodeURIComponent(hash)}`
        : `#${path}#${hash}`
      : `#${path}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    } else {
      setRoute({ path, hash });
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const pushToast = useCallback((title: string, detail?: string, tone: 'success' | 'error' | 'neutral' = 'success') => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, title, detail, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const enqueueIfOffline = useCallback(
    (label: string) => {
      if (!isOffline) return;
      setOfflineQueue((prev) => [
        ...prev,
        { id: `oq_${Date.now()}_${prev.length}`, label, createdAt: new Date().toISOString(), retries: 0 },
      ]);
    },
    [isOffline]
  );

  const retryOfflineQueue = useCallback(() => {
    if (isOffline) {
      setOfflineQueue((prev) => prev.map((item) => ({ ...item, retries: item.retries + 1 })));
      pushToast('Still offline', 'Queued changes will sync once connectivity returns.', 'neutral');
      return;
    }
    const count = offlineQueue.length;
    setOfflineQueue([]);
    if (count > 0) {
      pushToast('Changes synced', `${count} queued update${count === 1 ? '' : 's'} reconciled.`, 'success');
    } else {
      pushToast('Connection healthy', 'All local changes are up to date.', 'success');
    }
  }, [isOffline, offlineQueue.length, pushToast]);

  const openPaywall = useCallback((reason: string) => setPaywallReason(reason), []);
  const closePaywall = useCallback(() => setPaywallReason(null), []);
  const markPublicCalcUsed = useCallback(() => setHasUsedPublicCalc(true), []);

  const setTheme = useCallback((theme: ThemeMode) => setState((s) => ({ ...s, theme })), []);
  const setDensity = useCallback((density: DensityMode) => setState((s) => ({ ...s, density })), []);
  const setTextSize = useCallback((textSize: TextSize) => setState((s) => ({ ...s, textSize })), []);

  const updateProfile = useCallback(
    (patch: Partial<UserProfile>) => {
      enqueueIfOffline('Profile update');
      setState((s) => {
        const nextTier = patch.planTier ?? s.profile.planTier;
        const nextLimit = getEntitlementsForTier(nextTier).arthurMonthlyLimit;
        return {
          ...s,
          profile: { ...s.profile, ...patch },
          arthurQuotaLimit: nextLimit,
        };
      });
      void authApi.updateProfile(patch);
    },
    [enqueueIfOffline]
  );

  const togglePrivacyMask = useCallback(() => {
    setState((s) => {
      const next = !s.profile.privacyMasked;
      try {
        window.localStorage.setItem('pf_privacy_mode', String(next));
      } catch {
        // ignore storage errors
      }
      return { ...s, profile: { ...s.profile, privacyMasked: next } };
    });
  }, []);

  const upsertAccount = useCallback(
    (account: Account) => {
      enqueueIfOffline(`Account: ${account.name}`);
      setState((s) => {
        const exists = s.accounts.some((a) => a.id === account.id);
        return {
          ...s,
          accounts: exists
            ? s.accounts.map((a) => (a.id === account.id ? account : a))
            : [...s.accounts, account],
        };
      });
      void ledgerAccountsApi.upsertAccount(account);
    },
    [enqueueIfOffline]
  );

  const deleteAccount = useCallback(
    (id: string) => {
      enqueueIfOffline('Delete account');
      setState((s) => ({ ...s, accounts: s.accounts.filter((a) => a.id !== id) }));
      void ledgerAccountsApi.deleteAccount(id);
    },
    [enqueueIfOffline]
  );

  const upsertAsset = useCallback(
    (asset: AssetHolding) => {
      enqueueIfOffline(`Holding: ${asset.name}`);
      setState((s) => {
        const exists = s.assets.some((a) => a.id === asset.id);
        return {
          ...s,
          assets: exists ? s.assets.map((a) => (a.id === asset.id ? asset : a)) : [asset, ...s.assets],
        };
      });
      void portfolioGoalsApi.upsertAsset(asset);
    },
    [enqueueIfOffline]
  );

  const deleteAsset = useCallback(
    (id: string) => {
      enqueueIfOffline('Delete holding');
      setState((s) => ({ ...s, assets: s.assets.filter((a) => a.id !== id) }));
      void portfolioGoalsApi.deleteAsset(id);
    },
    [enqueueIfOffline]
  );

  const upsertLiability = useCallback(
    (liability: Liability) => {
      enqueueIfOffline(`Liability: ${liability.name}`);
      setState((s) => {
        const exists = s.liabilities.some((l) => l.id === liability.id);
        return {
          ...s,
          liabilities: exists
            ? s.liabilities.map((l) => (l.id === liability.id ? liability : l))
            : [liability, ...s.liabilities],
        };
      });
      void portfolioGoalsApi.upsertLiability(liability);
    },
    [enqueueIfOffline]
  );

  const deleteLiability = useCallback(
    (id: string) => {
      enqueueIfOffline('Delete liability');
      setState((s) => ({ ...s, liabilities: s.liabilities.filter((l) => l.id !== id) }));
      void portfolioGoalsApi.deleteLiability(id);
    },
    [enqueueIfOffline]
  );

  const upsertTransaction = useCallback(
    (tx: Transaction) => {
      enqueueIfOffline(`Transaction: ${tx.merchant}`);
      setState((s) => {
        const prevTx = s.transactions.find((t) => t.id === tx.id);
        const exists = Boolean(prevTx);
        const next = exists
          ? s.transactions.map((t) => (t.id === tx.id ? tx : t))
          : [tx, ...s.transactions];
        next.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
        let nextAccounts = s.accounts;
        if (prevTx) {
          nextAccounts = applyTxBalanceDelta(nextAccounts, prevTx, -1);
        }
        nextAccounts = applyTxBalanceDelta(nextAccounts, tx, 1);
        return { ...s, transactions: next, accounts: nextAccounts };
      });
      void ledgerAccountsApi
        .upsertTransaction(tx)
        .then(() => {
          if (stateRef.current.authenticated) {
            return ledgerAccountsApi.listAccounts().then((accounts) => {
              setState((s) => ({ ...s, accounts }));
            });
          }
        })
        .catch(() => {});
    },
    [enqueueIfOffline]
  );

  const deleteTransaction = useCallback(
    (id: string) => {
      enqueueIfOffline('Delete transaction');
      setState((s) => {
        const prevTx = s.transactions.find((t) => t.id === id);
        const nextAccounts = prevTx ? applyTxBalanceDelta(s.accounts, prevTx, -1) : s.accounts;
        return {
          ...s,
          transactions: s.transactions.filter((t) => t.id !== id),
          accounts: nextAccounts,
        };
      });
      void ledgerAccountsApi
        .deleteTransaction(id)
        .then(() => {
          if (stateRef.current.authenticated) {
            return ledgerAccountsApi.listAccounts().then((accounts) => {
              setState((s) => ({ ...s, accounts }));
            });
          }
        })
        .catch(() => {});
    },
    [enqueueIfOffline]
  );

  const bulkAddTransactions = useCallback(
    (txs: Transaction[], importRec: ImportRecord) => {
      enqueueIfOffline(`Import ${txs.length} transactions`);
      setState((s) => {
        let nextAccounts = s.accounts;
        for (const tx of txs) {
          nextAccounts = applyTxBalanceDelta(nextAccounts, tx, 1);
        }
        return {
          ...s,
          transactions: [...txs, ...s.transactions].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
          accounts: nextAccounts,
          imports: [importRec, ...s.imports],
        };
      });
      void ledgerAccountsApi
        .commitBulkTransactions(txs, importRec)
        .then(() => {
          if (stateRef.current.authenticated) {
            return ledgerAccountsApi.listAccounts().then((accounts) => {
              setState((s) => ({ ...s, accounts }));
            });
          }
        })
        .catch(() => {});
    },
    [enqueueIfOffline]
  );

  const bulkAddAssets = useCallback(
    (holdings: AssetHolding[], importRec: ImportRecord) => {
      enqueueIfOffline(`Import ${holdings.length} holdings`);
      setState((s) => ({
        ...s,
        assets: [...holdings, ...s.assets],
        imports: [importRec, ...s.imports],
      }));
      void portfolioGoalsApi.commitBulkAssets(holdings, importRec);
    },
    [enqueueIfOffline]
  );

  const upsertBudget = useCallback(
    (budget: BudgetCategory) => {
      enqueueIfOffline(`Budget: ${budget.category}`);
      setState((s) => {
        const exists = s.budgets.some((b) => b.id === budget.id);
        return {
          ...s,
          budgets: exists ? s.budgets.map((b) => (b.id === budget.id ? budget : b)) : [...s.budgets, budget],
        };
      });
    },
    [enqueueIfOffline]
  );

  const deleteBudget = useCallback(
    (id: string) => {
      enqueueIfOffline('Delete budget');
      setState((s) => ({ ...s, budgets: s.budgets.filter((b) => b.id !== id) }));
    },
    [enqueueIfOffline]
  );

  const upsertGoal = useCallback(
    (goal: Goal) => {
      enqueueIfOffline(`Goal: ${goal.name}`);
      setState((s) => {
        const exists = s.goals.some((g) => g.id === goal.id);
        return {
          ...s,
          goals: exists ? s.goals.map((g) => (g.id === goal.id ? goal : g)) : [...s.goals, goal],
        };
      });
      void portfolioGoalsApi.upsertGoal(goal);
    },
    [enqueueIfOffline]
  );

  const deleteGoal = useCallback(
    (id: string) => {
      enqueueIfOffline('Delete goal');
      setState((s) => ({ ...s, goals: s.goals.filter((g) => g.id !== id) }));
      void portfolioGoalsApi.deleteGoal(id);
    },
    [enqueueIfOffline]
  );

  const updateFireFacts = useCallback(
    (patch: Partial<FireFacts>) => {
      enqueueIfOffline('FIRE assumptions update');
      setState((s) => ({ ...s, fireFacts: { ...s.fireFacts, ...patch } }));
      void portfolioGoalsApi.updateFireFacts(patch);
    },
    [enqueueIfOffline]
  );

  const upsertCategory = useCallback(
    (cat: CategoryDef) => {
      enqueueIfOffline(`Category: ${cat.name}`);
      setState((s) => {
        const exists = s.categories.some((c) => c.id === cat.id);
        return {
          ...s,
          categories: exists ? s.categories.map((c) => (c.id === cat.id ? cat : c)) : [...s.categories, cat],
        };
      });
      void ledgerAccountsApi.upsertCategory(cat);
    },
    [enqueueIfOffline]
  );

  const deleteCategory = useCallback(
    (id: string) => {
      enqueueIfOffline('Delete category');
      setState((s) => ({ ...s, categories: s.categories.filter((c) => c.id !== id) }));
      void ledgerAccountsApi.deleteCategory(id);
    },
    [enqueueIfOffline]
  );

  const upsertRecurring = useCallback(
    (rec: RecurringEntry) => {
      enqueueIfOffline(`Recurring: ${rec.name}`);
      setState((s) => {
        const exists = s.recurring.some((r) => r.id === rec.id);
        return {
          ...s,
          recurring: exists ? s.recurring.map((r) => (r.id === rec.id ? rec : r)) : [...s.recurring, rec],
        };
      });
      void ledgerAccountsApi.upsertRecurring(rec);
    },
    [enqueueIfOffline]
  );

  const deleteRecurring = useCallback(
    (id: string) => {
      enqueueIfOffline('Delete recurring entry');
      setState((s) => ({ ...s, recurring: s.recurring.filter((r) => r.id !== id) }));
      void ledgerAccountsApi.deleteRecurring(id);
    },
    [enqueueIfOffline]
  );

  const upsertExemptRule = useCallback(
    (rule: ExemptRule) => {
      enqueueIfOffline(`Exempt rule: ${rule.name}`);
      setState((s) => {
        const exists = s.exemptRules.some((r) => r.id === rule.id);
        return {
          ...s,
          exemptRules: exists ? s.exemptRules.map((r) => (r.id === rule.id ? rule : r)) : [...s.exemptRules, rule],
        };
      });
      void ledgerAccountsApi.upsertExemptRule(rule);
    },
    [enqueueIfOffline]
  );

  const deleteExemptRule = useCallback(
    (id: string) => {
      enqueueIfOffline('Delete exempt rule');
      setState((s) => ({ ...s, exemptRules: s.exemptRules.filter((r) => r.id !== id) }));
      void ledgerAccountsApi.deleteExemptRule(id);
    },
    [enqueueIfOffline]
  );

  const sendArthurPrompt = useCallback(
    (prompt: string, tone?: 'analyst' | 'coach') => {
      const trimmed = prompt.trim();
      if (!trimmed) return;
      const current = stateRef.current;
      const limit = getEntitlementsForTier(current.profile.planTier).arthurMonthlyLimit;
      if (current.arthurQuotaUsed >= limit) {
        setPaywallReason(`You have reached ${current.arthurQuotaUsed}/${limit} Arthur AI prompts on your ${current.profile.planTier === 'pro' ? 'Pro' : 'Free'} plan.`);
        return;
      }

      const userMsg: ArthurMessage = {
        id: `msg_u_${Date.now()}`,
        role: 'user',
        content: trimmed,
        timestamp: new Date().toISOString(),
      };

      // Render user message immediately (clean text, no tone prefix)
      setState((s) => ({
        ...s,
        arthurMessages: [...s.arthurMessages, userMsg],
      }));
      trackEvent('arthur_prompt_sent');

      void billingEngagementApi
        .sendArthurPrompt(trimmed, current, tone)
        .then(({ message: reply, usage }) => {
          setState((s) => ({
            ...s,
            arthurMessages: [...s.arthurMessages, reply],
            arthurQuotaUsed:
              typeof usage?.used === 'number'
                ? usage.used
                : Math.min(limit, s.arthurQuotaUsed + 1),
            arthurQuotaLimit:
              typeof usage?.limit === 'number' && usage.limit > 0
                ? usage.limit
                : limit,
            weeklyQuestDone: { ...s.weeklyQuestDone, ask_arthur: true },
          }));
        })
        .catch((err) => {
          const raw = err instanceof Error ? err.message : '';
          const looksLikeRawJson = raw.includes('{') || /groq|gemini|invalid_api_key|upstream provider/i.test(raw);
          const friendly = looksLikeRawJson || !raw
            ? 'Arthur AI is temporarily unavailable. Please try again in a moment.'
            : raw;
          pushToast('Arthur unavailable', friendly, 'error');
          const errMsg: ArthurMessage = {
            id: `msg_err_${Date.now()}`,
            role: 'assistant',
            content: friendly,
            timestamp: new Date().toISOString(),
          };
          setState((s) => ({
            ...s,
            arthurMessages: [...s.arthurMessages, errMsg],
          }));
        });
    },
    [pushToast]
  );

  const resolveProposal = useCallback(
    async (messageId: string, proposalId: string, decision: 'approved' | 'rejected') => {
      const targetMsg = stateRef.current.arthurMessages.find((m) => m.id === messageId);
      const targetProp = targetMsg?.proposals?.find((p) => p.id === proposalId);
      if (!targetProp || targetProp.status !== 'pending') return;

      if (decision === 'approved' && stateRef.current.authenticated) {
        try {
          if (
            targetProp.type === 'transaction_recategorize' ||
            targetProp.type === 'transaction_update'
          ) {
            const txId = String(targetProp.payload.transaction_id ?? targetProp.payload.entity_id ?? '');
            const { transaction_id: _tid, entity_id: _eid, ...changes } = targetProp.payload;
            const staged = await apiRequest<{ proposal_id: string }>(ENDPOINTS.AI.PROPOSALS, {
              method: 'POST',
              body: {
                proposal_type: targetProp.type,
                transaction_id: txId,
                changes,
                reason: targetProp.summary || targetProp.title,
              },
            });
            await apiRequest(ENDPOINTS.AI.PROPOSAL_RESOLVE(staged.proposal_id), {
              method: 'POST',
              body: { idempotency_key: `arthur_${proposalId}` },
            });
          } else if (targetProp.type === 'add_transaction') {
            await apiRequest(ENDPOINTS.LEDGER.CREATE, {
              method: 'POST',
              body: {
                transaction_date: String(targetProp.payload.date ?? todayISO()),
                merchant: String(targetProp.payload.merchant ?? 'Draft Entry'),
                category: String(targetProp.payload.category ?? 'Food'),
                subcategory: targetProp.payload.subCategory
                  ? String(targetProp.payload.subCategory)
                  : undefined,
                account_id: String(
                  targetProp.payload.accountId ?? stateRef.current.accounts[0]?.id ?? 'acc_hdfc'
                ),
                type: String(targetProp.payload.type ?? 'expense'),
                amount: Number(targetProp.payload.amount ?? 0),
                description: String(targetProp.payload.notes ?? 'Approved from Arthur AI'),
              },
            });
          } else if (targetProp.type === 'update_budget') {
            await apiRequest(ENDPOINTS.BUDGET.LIST, {
              method: 'POST',
              body: {
                category: String(targetProp.payload.category ?? 'Food'),
                bucket: String(targetProp.payload.bucket ?? 'wants'),
                limit: Number(targetProp.payload.limit ?? 10000),
              },
            });
          } else if (targetProp.type === 'create_goal') {
            await apiRequest(ENDPOINTS.GOALS.CREATE, {
              method: 'POST',
              body: {
                name: String(targetProp.payload.name ?? 'New Goal'),
                category: String(targetProp.payload.category ?? 'Lifestyle'),
                target_amount: Number(targetProp.payload.targetAmount ?? 500000),
                current_saved: Number(targetProp.payload.currentSaved ?? 0),
                target_date: String(targetProp.payload.targetDate ?? '2028-12-01'),
                expected_return: Number(targetProp.payload.expectedReturn ?? 7.0),
                priority: String(targetProp.payload.priority ?? 'medium'),
              },
            });
          } else if (targetProp.type === 'update_fire_sip') {
            await apiRequest(ENDPOINTS.FIRE.FACTS, {
              method: 'PUT',
              body: {
                monthly_sip: Number(
                  targetProp.payload.monthlySip ?? stateRef.current.fireFacts.monthlySip
                ),
              },
            });
          }
        } catch (err) {
          const detail = err instanceof Error ? err.message : 'Backend rejected proposal.';
          pushToast('Could not apply proposal', detail, 'error');
          return;
        }
      }

      setState((s) => {
        let next = { ...s };
        let approvedTitle = '';
        next.arthurMessages = s.arthurMessages.map((msg) => {
          if (msg.id !== messageId || !msg.proposals) return msg;
          return {
            ...msg,
            proposals: msg.proposals.map((p) => {
              if (p.id !== proposalId || p.status !== 'pending') return p;
              if (decision === 'approved') {
                approvedTitle = p.title;
                if (
                  p.type === 'transaction_recategorize' ||
                  p.type === 'transaction_update'
                ) {
                  const txId = String(p.payload.transaction_id ?? p.payload.entity_id ?? '');
                  next.transactions = next.transactions.map((tx) =>
                    tx.id === txId
                      ? {
                          ...tx,
                          category: p.payload.category ? String(p.payload.category) : tx.category,
                          subCategory: p.payload.subcategory
                            ? String(p.payload.subcategory)
                            : p.payload.subCategory
                              ? String(p.payload.subCategory)
                              : tx.subCategory,
                          merchant: p.payload.merchant ? String(p.payload.merchant) : tx.merchant,
                          amount:
                            p.payload.amount !== undefined ? Number(p.payload.amount) : tx.amount,
                        }
                      : tx
                  );
                } else if (p.type === 'update_budget') {
                  const cat = String(p.payload.category ?? 'Food');
                  const subCat = p.payload.subCategory ? String(p.payload.subCategory) : '';
                  const limit = Number(p.payload.limit ?? 10000);
                  const exists = next.budgets.some((b) => b.category === cat);
                  next.budgets = exists
                    ? next.budgets.map((b) => {
                        if (b.category !== cat) return b;
                        if (subCat) {
                          const existingSubs = b.subCategories ?? [];
                          const hasSub = existingSubs.some((sc) => sc.name === subCat);
                          const updatedSubs = hasSub
                            ? existingSubs.map((sc) => (sc.name === subCat ? { ...sc, limit } : sc))
                            : [...existingSubs, { name: subCat, limit }];
                          const totalLimit = updatedSubs.reduce((sum, sc) => sum + sc.limit, 0);
                          return { ...b, subCategories: updatedSubs, limit: totalLimit };
                        }
                        return { ...b, limit };
                      })
                    : [
                        ...next.budgets,
                        {
                          id: `bg_${Date.now()}`,
                          category: cat,
                          bucket: (p.payload.bucket as 'needs' | 'wants' | 'savings') ?? 'wants',
                          limit,
                          subCategories: subCat ? [{ name: subCat, limit }] : [],
                        },
                      ];
                } else if (p.type === 'update_fire_sip') {
                  next.fireFacts = {
                    ...next.fireFacts,
                    monthlySip: Number(p.payload.monthlySip ?? next.fireFacts.monthlySip),
                  };
                } else if (p.type === 'add_transaction') {
                  const tx: Transaction = {
                    id: `tx_arthur_${Date.now()}`,
                    date: String(p.payload.date ?? todayISO()),
                    merchant: String(p.payload.merchant ?? 'Draft Entry'),
                    category: String(p.payload.category ?? 'Food'),
                    subCategory: p.payload.subCategory ? String(p.payload.subCategory) : undefined,
                    accountId: String(p.payload.accountId ?? next.accounts[0]?.id ?? 'acc_hdfc'),
                    type: (p.payload.type as 'income' | 'expense' | 'transfer') ?? 'expense',
                    amount: Number(p.payload.amount ?? 0),
                    notes: String(p.payload.notes ?? 'Approved from Arthur AI'),
                  };
                  next.transactions = [tx, ...next.transactions].sort((a, b) =>
                    a.date < b.date ? 1 : a.date > b.date ? -1 : 0
                  );
                } else if (p.type === 'create_goal') {
                  const goal: Goal = {
                    id: `gl_arthur_${Date.now()}`,
                    name: String(p.payload.name ?? 'New Goal'),
                    category: String(p.payload.category ?? 'Lifestyle'),
                    targetAmount: Number(p.payload.targetAmount ?? 500000),
                    currentSaved: Number(p.payload.currentSaved ?? 0),
                    targetDate: String(p.payload.targetDate ?? '2028-12-01'),
                    expectedReturn: Number(p.payload.expectedReturn ?? 7.0),
                    priority: (p.payload.priority as 'high' | 'medium' | 'low') ?? 'medium',
                    linkedAssetCategory: (p.payload.linkedAssetCategory as Goal['linkedAssetCategory']) ?? 'debt',
                  };
                  next.goals = [...next.goals, goal];
                }
              }
              return { ...p, status: decision };
            }),
          };
        });

        if (decision === 'approved' && approvedTitle) {
          pushToast('Proposal approved', approvedTitle, 'success');
        } else if (decision === 'rejected') {
          pushToast('Proposal dismissed', 'No financial records were changed.', 'neutral');
        }
        return next;
      });
    },
    [pushToast]
  );

  const clearArthurChat = useCallback(() => {
    setState((s) => ({ ...s, arthurMessages: INITIAL_STATE.arthurMessages }));
    pushToast('Conversation reset', undefined, 'neutral');
  }, [pushToast]);

  const toggleLessonComplete = useCallback((lessonId: string) => {
    void apiRequest(ENDPOINTS.LEARNING.TOGGLE_LESSON(lessonId), { method: 'POST' }).catch(() => {});
    setState((s) => {
      const done = s.completedLessons.includes(lessonId);
      return {
        ...s,
        completedLessons: done
          ? s.completedLessons.filter((id) => id !== lessonId)
          : [...s.completedLessons, lessonId],
      };
    });
  }, []);

  const submitFeedback = useCallback(
    (entry: Omit<FeedbackEntry, 'id' | 'createdAt' | 'status'>) => {
      enqueueIfOffline('Feedback submission');
      void billingEngagementApi.submitFeedback(entry).then((full) => {
        setState((s) => ({ ...s, feedback: [full, ...s.feedback] }));
        pushToast('Feedback submitted', 'Thank you for helping improve PocketFi.', 'success');
      });
    },
    [enqueueIfOffline, pushToast]
  );

  const markNotificationRead = useCallback((id: string) => {
    void apiRequest(ENDPOINTS.ENGAGEMENT.NOTIFICATION_READ(id), { method: 'POST' }).catch(() => {});
    setState((s) => ({
      ...s,
      notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    }));
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    void apiRequest(ENDPOINTS.ENGAGEMENT.NOTIFICATIONS_READ_ALL, { method: 'POST' }).catch(() => {});
    setState((s) => ({
      ...s,
      notifications: s.notifications.map((n) => ({ ...n, read: true })),
    }));
  }, []);

  const completeDailyCheckIn = useCallback(() => {
    void billingEngagementApi.logDailyCheckIn().then(({ date }) => {
      setState((s) => {
        if (s.hasSeenCheckInToday) return s;
        return {
          ...s,
          hasSeenCheckInToday: true,
          profile: {
            ...s.profile,
            dailyStreak: s.profile.dailyStreak + 1,
            lastCheckInDate: date,
          },
        };
      });
      pushToast('Daily check-in logged', 'Streak extended.', 'success');
    });
  }, [pushToast]);

  const toggleWeeklyQuest = useCallback((questId: string) => {
    setState((s) => ({
      ...s,
      weeklyQuestDone: { ...s.weeklyQuestDone, [questId]: !s.weeklyQuestDone[questId] },
    }));
  }, []);

  const setAuthenticated = useCallback(
    (authenticated: boolean) => {
      if (!authenticated) {
        void logoutSession();
        setState(buildEmptyState());
        return;
      }
      setState((s) => ({ ...s, authenticated: true }));
      void hydrateFromBackend();
    },
    [hydrateFromBackend]
  );

  const completeOnboarding = useCallback(
    (patch: Partial<UserProfile>, firePatch?: Partial<FireFacts>, goalsToAdd?: Goal[]) => {
      setState((s) => ({
        ...s,
        onboardingComplete: true,
        authenticated: true,
        profile: { ...s.profile, ...patch },
        fireFacts: firePatch ? { ...s.fireFacts, ...firePatch } : s.fireFacts,
        goals: goalsToAdd && goalsToAdd.length > 0 ? [...goalsToAdd, ...s.goals] : s.goals,
      }));
      setDataViewMode('ready');
      pushToast('Workspace configured', 'Welcome to PocketFi.', 'success');
      navigate('/app/overview');
    },
    [navigate, pushToast]
  );

  const resetDemoData = useCallback(() => {
    if (stateRef.current.profile.role !== 'admin') {
      pushToast('Admin only', 'Sample workspace is restricted to admin accounts.', 'error');
      return;
    }
    setState(buildAdminDemoWorkspace(stateRef.current.profile));
    setDataViewMode('ready');
    setOfflineQueue([]);
    setSimulatedOffline(false);
    pushToast('Admin demo workspace loaded', 'Isolated sample data active.', 'neutral');
  }, [pushToast]);

  const eraseAllUserData = useCallback(() => {
    void authApi.eraseAllData().then(() => {
      setState(buildEmptyState());
      setDataViewMode('empty');
      pushToast('Account erased', 'All financial records deleted.', 'neutral');
    });
  }, [pushToast]);

  const runBetaMigration = useCallback(async () => {
    const res = await migrateBetaDataToAccount();
    setBetaAssessment(null);
    await hydrateFromBackend();
    pushToast(
      res.failed === 0 ? 'Beta data migrated' : 'Partial migration completed',
      `Migrated accounts (${res.migrated.accounts ?? 0}), transactions (${res.migrated.transactions ?? 0}), goals (${res.migrated.goals ?? 0}). Backup kept at ${res.backupKey}.`,
      res.failed === 0 ? 'success' : 'neutral'
    );
  }, [hydrateFromBackend, pushToast]);

  const dismissBetaMigration = useCallback(() => {
    setBetaAssessment(null);
  }, []);

  const setDemoPreview = useCallback(
    (enabled: boolean) => {
      if (stateRef.current.profile.role !== 'admin') return;
      setIsDemoPreview(enabled);
      if (enabled) {
        setState(buildAdminDemoWorkspace(stateRef.current.profile));
      } else {
        setState((s) => ({ ...buildEmptyState(), authenticated: true, onboardingComplete: true, profile: s.profile }));
        void hydrateFromBackend();
      }
    },
    [hydrateFromBackend]
  );

  const value = useMemo<PocketFiContextValue>(
    () => ({
      state,
      stateRef,
      route,
      navigate,
      dataViewMode,
      setDataViewMode,
      toasts,
      pushToast,
      dismissToast,
      commandOpen,
      setCommandOpen,
      quickAddOpen,
      setQuickAddOpen,
      globalModal,
      setGlobalModal,
      entitlements,
      paywallReason,
      openPaywall,
      closePaywall,
      isOffline,
      setSimulatedOffline,
      offlineQueue,
      retryOfflineQueue,
      hasUsedPublicCalc,
      markPublicCalcUsed,
      setTheme,
      setDensity,
      setTextSize,
      updateProfile,
      togglePrivacyMask,
      upsertAccount,
      deleteAccount,
      upsertAsset,
      deleteAsset,
      upsertLiability,
      deleteLiability,
      upsertTransaction,
      deleteTransaction,
      bulkAddTransactions,
      bulkAddAssets,
      reviewedTxIds,
      toggleTransactionReviewed,
      markTransactionsReviewed,
      upsertBudget,
      deleteBudget,
      upsertGoal,
      deleteGoal,
      updateFireFacts,
      upsertCategory,
      deleteCategory,
      upsertRecurring,
      deleteRecurring,
      upsertExemptRule,
      deleteExemptRule,
      sendArthurPrompt,
      resolveProposal,
      clearArthurChat,
      toggleLessonComplete,
      submitFeedback,
      markNotificationRead,
      markAllNotificationsRead,
      completeDailyCheckIn,
      toggleWeeklyQuest,
      authBootstrapped,
      refreshData: hydrateFromBackend,
      betaAssessment,
      runBetaMigration,
      dismissBetaMigration,
      isDemoPreview,
      setDemoPreview,
      setAuthenticated,
      completeOnboarding,
      resetDemoData,
      eraseAllUserData,
    }),
    [
      state,
      route,
      navigate,
      dataViewMode,
      toasts,
      pushToast,
      dismissToast,
      commandOpen,
      quickAddOpen,
      globalModal,
      entitlements,
      paywallReason,
      openPaywall,
      closePaywall,
      isOffline,
      offlineQueue,
      retryOfflineQueue,
      hasUsedPublicCalc,
      markPublicCalcUsed,
      setTheme,
      setDensity,
      setTextSize,
      updateProfile,
      togglePrivacyMask,
      upsertAccount,
      deleteAccount,
      upsertAsset,
      deleteAsset,
      upsertLiability,
      deleteLiability,
      upsertTransaction,
      deleteTransaction,
      bulkAddTransactions,
      bulkAddAssets,
      reviewedTxIds,
      toggleTransactionReviewed,
      markTransactionsReviewed,
      upsertBudget,
      deleteBudget,
      upsertGoal,
      deleteGoal,
      updateFireFacts,
      upsertCategory,
      deleteCategory,
      upsertRecurring,
      deleteRecurring,
      upsertExemptRule,
      deleteExemptRule,
      sendArthurPrompt,
      resolveProposal,
      clearArthurChat,
      toggleLessonComplete,
      submitFeedback,
      markNotificationRead,
      markAllNotificationsRead,
      completeDailyCheckIn,
      toggleWeeklyQuest,
      authBootstrapped,
      hydrateFromBackend,
      betaAssessment,
      runBetaMigration,
      dismissBetaMigration,
      isDemoPreview,
      setDemoPreview,
      setAuthenticated,
      completeOnboarding,
      resetDemoData,
      eraseAllUserData,
    ]
  );

  return <PocketFiContext.Provider value={value}>{children}</PocketFiContext.Provider>;
}

export function usePocketFi(): PocketFiContextValue {
  const ctx = useContext(PocketFiContext);
  if (!ctx) throw new Error('usePocketFi must be used within PocketFiProvider');
  return ctx;
}
