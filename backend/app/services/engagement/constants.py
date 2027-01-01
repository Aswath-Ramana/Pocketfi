from typing import Any

MAX_DAILY_XP_CAP = 100
XP_PER_LEVEL = 100
CREDITS_TARGET = 100
XP_MILESTONE = 1000
MILESTONE_CREDITS_BONUS = 100
PULSE_FLAT_RUPEES = 1.0

LEVEL_TITLES = [
    "Money Rookie",
    "Budget Builder",
    "Wealth Architect",
    "FIRE Navigator",
    "Financial Sovereign",
    "Portfolio Strategist",
    "Wealth Master",
    "Independence Planner",
    "Legacy Builder",
    "Financial Sovereign II",
]

DAILY_FINANCIAL_ADVICE: list[str] = [
    "Pay yourself first: automate savings on salary day before discretionary spending.",
    "Track every expense for one week — awareness alone often cuts wasteful spending by 10–15%.",
    "Keep 3–6 months of essential expenses in liquid accounts before chasing high-risk returns.",
    "Review subscriptions quarterly; unused recurring charges silently drain long-term wealth.",
    "Use the 50/30/20 split as a starting point, then adjust for your city and debt obligations.",
    "Never invest emergency-fund money in equities — liquidity beats return for safety reserves.",
    "Compare loan prepayment vs investing: if loan rate exceeds expected after-tax return, prepay first.",
    "Rebalance portfolio allocation at least once a year instead of reacting to daily market noise.",
    "Name your goals with amounts and dates — vague goals rarely get funded consistently.",
    "Before a large purchase, wait 48 hours. Impulse control protects compounding.",
]

PLAN_CATALOG = {
    "free": {
        "label": "Free",
        "price": "₹0",
        "highlights": ["Ledger, budget, and goals", "2 goals, earn up to 2 more", "5 statement uploads/mo"],
    },
    "pro": {
        "label": "Pro",
        "tier": "pro",
        "price_monthly": "₹49",
        "price_annual": "₹499",
        "price_lifetime": "₹999",
        "highlights": ["Unlimited goals and imports", "500 Arthur messages/mo", "Monte Carlo FIRE and AI scenarios"],
    },
}

PROFILE_TASK_DEFS: list[dict[str, Any]] = [
    {
        "id": "complete_profile",
        "title": "Complete your profile",
        "description": "Finish onboarding profile basics.",
        "action_route": "/app/settings",
        "xp_reward": 25,
        "credit_reward": 15,
    },
    {
        "id": "add_first_account",
        "title": "Add your first account",
        "description": "Connect a bank, wallet, or investment account.",
        "action_route": "/app/assets",
        "xp_reward": 30,
        "credit_reward": 20,
    },
    {
        "id": "log_first_transaction",
        "title": "Log your first transaction",
        "description": "Record income or expense in the ledger.",
        "action_route": "/app/ledger",
        "xp_reward": 25,
        "credit_reward": 15,
    },
    {
        "id": "log_transaction_today",
        "title": "Log a transaction today",
        "description": "Keep your ledger fresh with today's activity.",
        "action_route": "/app/ledger",
        "xp_reward": 15,
        "credit_reward": 10,
    },
    {
        "id": "set_budget",
        "title": "Set a budget category",
        "description": "Create at least one budget allocation.",
        "action_route": "/app/budget",
        "xp_reward": 20,
        "credit_reward": 12,
    },
    {
        "id": "create_goal",
        "title": "Create a financial goal",
        "description": "Define what you're building toward.",
        "action_route": "/app/goals",
        "xp_reward": 25,
        "credit_reward": 15,
    },
]
