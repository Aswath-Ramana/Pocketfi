export const ENDPOINTS = {
  AUTH: {
    ME: '/auth/me',
    PROFILE: '/auth/profile',
    PRIVACY: '/auth/privacy',
    ONBOARDING_STATE: '/auth/onboarding-state',
    DELETE_ACCOUNT: '/auth/delete-account',
  },
  ACCOUNT: {
    EXPORT: '/account/export',
  },
  ACCOUNTS: {
    LIST: '/accounts',
    CREATE: '/accounts',
    ITEM: (id: string) => `/accounts/${encodeURIComponent(id)}`,
  },
  LEDGER: {
    LIST: '/ledger/transactions',
    CREATE: '/ledger/transactions',
    BULK: '/ledger/transactions/bulk',
    ITEM: (id: string) => `/ledger/transactions/${encodeURIComponent(id)}`,
    CATEGORIES: '/budget/custom-categories',
    CATEGORY_ITEM: (id: string) => `/budget/custom-categories/${encodeURIComponent(id)}`,
    RECURRING: '/budget/recurring',
    RECURRING_ITEM: (id: string) => `/budget/recurring/${encodeURIComponent(id)}`,
    EXEMPT_RULES: '/budget/rules',
    EXEMPT_RULE_ITEM: (id: string) => `/budget/rules/${encodeURIComponent(id)}`,
  },
  PARSER: {
    SMS: '/parser/sms',
    STATEMENT_PREVIEW: '/parser/file-preview',
    CSV_PREVIEW: '/parser/csv-preview',
    STATEMENT_COMMIT: '/parser/csv-commit',
    HOLDINGS_COMMIT: '/parser/holdings-commit',
  },
  PORTFOLIO: {
    ASSETS: '/portfolio/assets',
    ASSET_ITEM: (id: string) => `/portfolio/assets/${encodeURIComponent(id)}`,
    ASSETS_BULK: '/portfolio/assets/bulk',
    LIABILITIES: '/portfolio/liabilities',
    LIABILITY_ITEM: (id: string) => `/portfolio/liabilities/${encodeURIComponent(id)}`,
  },
  GOALS: {
    LIST: '/goals',
    CREATE: '/goals',
    ITEM: (id: string) => `/goals/${encodeURIComponent(id)}`,
  },
  BUDGET: {
    LIST: '/budget',
    ITEM: (id: string) => `/budget/${encodeURIComponent(id)}`,
  },
  FIRE: {
    FACTS: '/fire/facts',
    MONTE_CARLO: '/fire/monte-carlo',
  },
  AI: {
    ARTHUR_CHAT: '/ai/arthur-chat',
    PROPOSALS: '/ai/proposals',
    PROPOSAL_RESOLVE: (id: string) => `/ledger/proposals/${encodeURIComponent(id)}/apply`,
  },
  ENGAGEMENT: {
    DAILY_CHECKIN: '/engagement/daily-checkin',
    WEEKLY_QUESTS: '/engagement/weekly-recap',
    NOTIFICATIONS: '/notifications',
    NOTIFICATION_READ: (id: string) => `/notifications/${encodeURIComponent(id)}/read`,
    NOTIFICATIONS_READ_ALL: '/notifications/read-all',
  },
  LEARNING: {
    PROGRESS: '/learning/lessons',
    TOGGLE_LESSON: (id: string) => `/learning/lessons/${encodeURIComponent(id)}/toggle`,
  },
} as const;
