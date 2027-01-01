"""PocketFi Score — 5-dimension financial health model."""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.core.entitlements import get_plan_tier, has_feature
from app.models.user import Profile
from app.services.financial_planner_service import calculate_master_financial_plan
from app.services.user_financial_metrics import load_user_financial_inputs

HEALTH_COVER_MIN_INDIVIDUAL = 500_000.0
HEALTH_COVER_RECOMMENDED = 1_000_000.0
TERM_INCOME_MULTIPLIER_MIN = 10.0
TERM_INCOME_MULTIPLIER_TARGET = 15.0


def evaluate_insurance_adequacy(
    *,
    annual_income: float,
    total_liabilities: float,
    term_cover_amount: float | None,
    health_cover_amount: float | None,
) -> dict[str, Any]:
    """Assess term life and health insurance cover adequacy."""
    term_cover = max(0.0, float(term_cover_amount or 0.0))
    health_cover = max(0.0, float(health_cover_amount or 0.0))
    annual_inc = max(0.0, float(annual_income or 0.0))
    liabilities = max(0.0, float(total_liabilities or 0.0))

    recommended_term_min = round(annual_inc * TERM_INCOME_MULTIPLIER_MIN + liabilities, 2)
    recommended_term_target = round(annual_inc * TERM_INCOME_MULTIPLIER_TARGET + liabilities, 2)

    term_gap = round(max(0.0, recommended_term_min - term_cover), 2)
    health_gap = round(max(0.0, HEALTH_COVER_RECOMMENDED - health_cover), 2)

    if recommended_term_min <= 0:
        term_status = "unknown_income" if term_cover == 0 else "adequate"
        term_score = 50.0 if term_cover == 0 else 100.0
    elif term_cover >= recommended_term_target:
        term_status = "strong"
        term_score = 100.0
    elif term_cover >= recommended_term_min:
        term_status = "adequate"
        term_score = 80.0
    elif term_cover > 0:
        term_status = "underinsured"
        ratio = term_cover / recommended_term_min
        term_score = round(max(20.0, ratio * 75.0), 1)
    else:
        term_status = "missing"
        term_score = 0.0

    if health_cover >= HEALTH_COVER_RECOMMENDED:
        health_status = "strong"
        health_score = 100.0
    elif health_cover >= HEALTH_COVER_MIN_INDIVIDUAL:
        health_status = "adequate"
        health_score = 75.0
    elif health_cover > 0:
        health_status = "underinsured"
        health_score = round(max(20.0, (health_cover / HEALTH_COVER_MIN_INDIVIDUAL) * 65.0), 1)
    else:
        health_status = "missing"
        health_score = 0.0

    composite_score = round((term_score + health_score) / 2.0, 1)
    if term_status in ("missing", "underinsured") or health_status in ("missing", "underinsured"):
        overall_status = "underinsured"
    elif term_status == "strong" and health_status == "strong":
        overall_status = "strong"
    else:
        overall_status = "adequate"

    return {
        "score": composite_score,
        "status": overall_status,
        "term": {
            "current_cover": round(term_cover, 2),
            "recommended_min": recommended_term_min,
            "recommended_target": recommended_term_target,
            "shortfall": term_gap,
            "status": term_status,
        },
        "health": {
            "current_cover": round(health_cover, 2),
            "min_individual_floor": HEALTH_COVER_MIN_INDIVIDUAL,
            "recommended_floor": HEALTH_COVER_RECOMMENDED,
            "shortfall": health_gap,
            "status": health_status,
        },
    }


def _score_band(value: float, bands: list[tuple[float, float]]) -> float:
    for threshold, points in bands:
        if value >= threshold:
            return points
    return bands[-1][1] if bands else 0.0


def calculate_financial_health_score(db: Session, user_id: str) -> dict[str, Any]:
    inputs = load_user_financial_inputs(db, user_id)
    planner = calculate_master_financial_plan(
        monthly_inflows=inputs["monthly_inflows"],
        monthly_outflows=inputs["monthly_outflows"],
        current_age=inputs["current_age"],
        retire_age=inputs["retire_age"],
        current_net_worth=inputs["net_worth"],
        liquid_assets=inputs["liquid_assets"],
        goals=inputs["goals"],
    )

    surplus = inputs["monthly_surplus"]
    outflows = max(1.0, inputs["monthly_outflows"])
    inflows = max(1.0, inputs["monthly_inflows"])
    savings_rate = (surplus / inflows) * 100.0
    emergency_months = inputs["liquid_assets"] / outflows
    debt_ratio = (inputs["total_liabilities"] / max(1.0, inputs["total_assets"])) * 100.0 if inputs["total_assets"] > 0 else 0.0

    cash_flow_score = _score_band(savings_rate, [(40, 20), (30, 17), (20, 14), (10, 10), (0, 6)])
    emergency_score = _score_band(emergency_months, [(6, 20), (4, 16), (3, 12), (2, 8), (0, 4)])
    debt_score = _score_band(100 - debt_ratio, [(80, 20), (65, 16), (50, 12), (35, 8), (0, 4)])
    savings_score = _score_band(savings_rate, [(35, 20), (25, 16), (15, 12), (8, 8), (0, 4)])

    readiness = float(planner["cashflow_summary"].get("readiness_score_pct", 0) or 0)
    allocation_score = _score_band(readiness, [(100, 20), (80, 16), (60, 12), (40, 8), (0, 4)])

    breakdown = {
        "cash_flow": round(cash_flow_score, 1),
        "emergency_fund": round(emergency_score, 1),
        "debt": round(debt_score, 1),
        "savings_rate": round(savings_score, 1),
        "investment_allocation": round(allocation_score, 1),
    }
    total = round(sum(breakdown.values()), 1)

    profile = db.query(Profile).filter(Profile.user_id == user_id).first()
    annual_income = inflows * 12.0 if inputs["monthly_inflows"] > 0 else 0.0
    term_cover = float(profile.term_cover_amount or 0.0) if profile and profile.term_cover_amount is not None else None
    health_cover = float(profile.health_cover_amount or 0.0) if profile and profile.health_cover_amount is not None else None
    insurance_adequacy = evaluate_insurance_adequacy(
        annual_income=annual_income,
        total_liabilities=inputs["total_liabilities"],
        term_cover_amount=term_cover,
        health_cover_amount=health_cover,
    )

    opportunities = []
    if emergency_score < 14:
        opportunities.append(
            {
                "title": "Build emergency fund",
                "detail": f"You have ~{emergency_months:.1f} months of expenses in liquid cash. Target 6 months.",
                "impact": "high",
            }
        )
    if savings_score < 12:
        opportunities.append(
            {
                "title": "Increase savings rate",
                "detail": f"Current savings rate is {savings_rate:.1f}%. Aim for 25%+ to accelerate goals.",
                "impact": "high",
            }
        )
    if debt_score < 12 and inputs["total_liabilities"] > 0:
        opportunities.append(
            {
                "title": "Reduce debt load",
                "detail": f"Debt is {debt_ratio:.0f}% of total assets. Pay down high-interest liabilities first.",
                "impact": "medium",
            }
        )
    if insurance_adequacy["term"]["status"] in ("missing", "underinsured"):
        opportunities.append(
            {
                "title": "Close term life cover gap",
                "detail": (
                    f"Term cover is ₹{insurance_adequacy['term']['current_cover']:,.0f}; "
                    f"target at least ₹{insurance_adequacy['term']['recommended_min']:,.0f} "
                    f"(10x annual income + liabilities)."
                ),
                "impact": "high",
            }
        )
    if insurance_adequacy["health"]["status"] in ("missing", "underinsured"):
        opportunities.append(
            {
                "title": "Upgrade health insurance cover",
                "detail": (
                    f"Health cover is ₹{insurance_adequacy['health']['current_cover']:,.0f}; "
                    f"aim for ₹{HEALTH_COVER_MIN_INDIVIDUAL:,.0f} minimum "
                    f"(₹{HEALTH_COVER_RECOMMENDED:,.0f} recommended)."
                ),
                "impact": "high",
            }
        )
    if not opportunities:
        opportunities.append(
            {
                "title": "Stay consistent",
                "detail": "Your fundamentals look healthy. Keep tracking and review goals quarterly.",
                "impact": "low",
            }
        )

    tier = get_plan_tier(db, user_id)
    advanced = has_feature(db, user_id, "advanced_health_score")

    return {
        "score": total,
        "max_score": 100,
        "grade": "Excellent" if total >= 85 else "Good" if total >= 70 else "Fair" if total >= 55 else "Needs Attention",
        "breakdown": breakdown if advanced else {k: breakdown[k] for k in list(breakdown.keys())[:2]},
        "breakdown_locked": not advanced,
        "insurance_adequacy": insurance_adequacy,
        "top_opportunity": opportunities[0],
        "opportunities": opportunities if advanced else opportunities[:1],
        "plan_tier": tier,
        "inputs": {
            "monthly_inflows": round(inputs["monthly_inflows"], 2),
            "monthly_outflows": round(inputs["monthly_outflows"], 2),
            "monthly_surplus": round(surplus, 2),
            "savings_rate_pct": round(savings_rate, 1),
            "emergency_fund_months": round(emergency_months, 1),
            "net_worth": round(inputs["net_worth"], 2),
            "total_debt": round(inputs["total_liabilities"], 2),
            "term_cover_amount": round(term_cover or 0.0, 2),
            "health_cover_amount": round(health_cover or 0.0, 2),
        },
        "planner_readiness_pct": readiness,
    }


def build_financial_snapshot(db: Session, user_id: str) -> dict[str, Any]:
    inputs = load_user_financial_inputs(db, user_id)
    health = calculate_financial_health_score(db, user_id)
    planner = calculate_master_financial_plan(
        monthly_inflows=inputs["monthly_inflows"],
        monthly_outflows=inputs["monthly_outflows"],
        current_age=inputs["current_age"],
        retire_age=inputs["retire_age"],
        current_net_worth=inputs["net_worth"],
        liquid_assets=inputs["liquid_assets"],
        goals=inputs["goals"],
    )

    fire_standard = planner["fire_tiers"]["standard_fire"]
    rate = inputs["savings_rate_pct"]
    if isinstance(rate, (int, float)):
        rate_clause = f"a {rate:.0f}% savings rate"
    else:
        rate_clause = "no recorded income, so the savings rate is undefined"
    arthur_intro = (
        f"Your PocketFi Score is {health['score']}/100. "
        f"Net worth is ₹{inputs['net_worth']:,.0f} with {rate_clause}. "
        f"{health['top_opportunity']['detail']}"
    )

    return {
        "net_worth": round(inputs["net_worth"], 2),
        "monthly_income": round(inputs["monthly_inflows"], 2),
        "monthly_expenses": round(inputs["monthly_outflows"], 2),
        "monthly_surplus": round(inputs["monthly_surplus"], 2),
        "savings_rate_pct": inputs["savings_rate_pct"],
        "total_debt": round(inputs["total_liabilities"], 2),
        "emergency_fund_months": health["inputs"]["emergency_fund_months"],
        "fire_number_standard": fire_standard,
        "health_score": health,
        "goals_count": len(inputs["goals"]),
        "arthur_first_insight": arthur_intro,
        "planner_summary": planner,
    }
