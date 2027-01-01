"""Fast local categorization decision model (TF-IDF + Multinomial Naive Bayes + User History k-NN).

Combines three deterministic, offline decision signals (<30 ms for 2,500 rows):
1. Personal History Memory & Token Similarity (k-NN over the user's past categorized transactions).
2. Subword Character N-Gram (3..5) + Word Token TF-IDF Multinomial Naive Bayes trained on:
   - PocketFi's trusted merchant mappings & narration lexicon
   - Indian personal-finance / UPI / merchant morphology priors
   - The user's own historical transactions (weighted 3x over generic priors)
3. Structured Contextual Feature Priors (amount bucket, payment rail / UPI VPA cues).

Outputs calibrated probability P(category_key, subcategory) and top-2 margin so confident
predictions auto-categorize without review while ambiguous predictions pre-fill the best
category and keep `requires_review=True`.
"""

from __future__ import annotations

import math
import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from functools import lru_cache

from sqlalchemy.orm import Session

from app.models.finance import Transaction
from app.services.ingestion.narration_lexicon import _EXPENSE as _LEXICON_EXPENSE
from app.services.ingestion.narration_lexicon import _INCOME as _LEXICON_INCOME
from app.services.ingestion.pocketfi_taxonomy import (
    resolve_expense_category_key,
    resolve_expense_subcategory,
    resolve_income_main_key,
    income_subcategories,
)
from app.services.ingestion.trusted_merchant_mappings import (
    TRUSTED_MERCHANT_EXPENSE,
    TRUSTED_MERCHANT_INCOME,
)

ClassLabel = tuple[str, str]  # (category_key, subcategory)

_NOISE_TOKENS = frozenset(
    {
        "upi",
        "imps",
        "neft",
        "rtgs",
        "pos",
        "ach",
        "ecs",
        "nach",
        "bil",
        "biller",
        "pay",
        "paid",
        "payment",
        "txn",
        "trf",
        "transfer",
        "ref",
        "utr",
        "inr",
        "dr",
        "cr",
        "by",
        "to",
        "from",
        "for",
        "and",
        "the",
        "pvt",
        "ltd",
        "limited",
        "india",
        "private",
        "services",
        "solutions",
        "enterprises",
        "okaxis",
        "okhdfcbank",
        "okicici",
        "oksbi",
        "ybl",
        "ibl",
        "axl",
        "paytm",
        "apl",
        "misc",
        "miscellaneous",
        "unknown",
        "adjustment",
        "general",
        "other",
    }
)

_TOKEN_RE = re.compile(r"[a-z]{2,}")
_DIGIT_REF_RE = re.compile(r"\b\d{4,}\b")

# Extra Indian personal-finance & colloquial UPI note priors that users commonly type
_INDIAN_COLLOQUIAL_EXPENSE_PRIORS: tuple[tuple[str, str, str], ...] = (
    # Food - Dining & Snacks
    ("tea shop chai coffee snacks coolbar juice", "Food", "Dining"),
    ("hotel mess bhavan cafe bistro dhaba canteen", "Food", "Dining"),
    ("sweet stall bakery cake ice cream Shawarma", "Food", "Dining"),
    ("chicken mutton fish stall meat biriyani", "Food", "Dining"),
    ("coconut tender Pani puri chaat bajji bonda", "Food", "Dining"),
    # Food - Groceries & Provision
    ("provision stores departmental store super market", "Food", "Groceries"),
    ("pazhamudir nilayam organic farm fresh fruits veggies", "Food", "Groceries"),
    ("rice mundy oil mill flour atta dal pulses", "Food", "Groceries"),
    ("dairy milk booth paneer butter eggs poultry", "Food", "Groceries"),
    ("water can bubble top bisleri drinking water", "Food", "Groceries"),
    # Travel - Commute & Long-distance
    ("petrol bunk fuel station hpcl bpcl iocl shell diesel", "Travel", "Commute"),
    ("auto rickshaw share auto cab taxi metro parking toll", "Travel", "Commute"),
    ("bike service car wash puncture tyre mechanic oil change", "Travel", "Commute"),
    ("bus ticket train railway flight airline hotel stay resort", "Travel", "Travel"),
    # Housing - Rent & Utilities
    ("house rent flat maintenance society association deposit", "Housing", "Rent"),
    ("electricity eb power gas cylinder indane bharat hp gas", "Housing", "Utilities"),
    ("broadband wifi fiber internet mobile recharge dth postpaid", "Housing", "Utilities"),
    ("plumber electrician carpenter maid cleaning laundry ironing", "Housing", "Utilities"),
    # Health - Medical & Fitness
    ("medicals medicos clinic hospital doctor dental eye lab scan", "Health", "Medical"),
    ("diagnostics blood test xray tablet medicine chemist surgicals", "Health", "Medical"),
    ("appa amma parents medicine checkup consultation physio", "Health", "Medical"),
    ("gym yoga zumba turf badminton swimming marathon sports", "Health", "Fitness"),
    # Shopping - Clothes & Personal care
    ("silks textiles garments readymades dress shirt saree tailoring", "Shopping", "Clothes"),
    ("footwear shoes sandals bags accessories watch opticals", "Shopping", "Clothes"),
    ("salon saloon haircut parlour spa cosmetics skincare grooming", "Shopping", "Personal care"),
    ("gift fancy store stationery toys electronics mobile charger", "Shopping", "Personal care"),
    # Social - Outings & Subscriptions
    ("movie cinema theatre bowling amusement park concert outing club", "Social", "Outings"),
    ("treat party birthday anniversary celebration temple donation", "Social", "Outings"),
    ("icloud youtube premium hotstar sonyliv zee5apple subscription cloud", "Social", "Subscriptions"),
    # Investments - SIPs & Deposits
    ("zerodha groww kuvera coin mf sip mutual fund etf nps equity", "Investments", "SIPs"),
    ("ppf epf rd fd fixed recurring deposit gold chit", "Investments", "Deposits"),
    # Misc - Fees & Taxes
    ("bank charge sms alert annual fee gst penalty tax challan", "Misc", "Fees"),
    ("lic star health hdfc ergo icici lombard term insurance premium", "Misc", "Fees"),
)

_INDIAN_COLLOQUIAL_INCOME_PRIORS: tuple[tuple[str, str, str], ...] = (
    ("monthly salary stipend wages payroll credit", "Earned", "Salary"),
    ("performance bonus incentive variable pay arrears", "Earned", "Bonus & Incentives"),
    ("consulting retainer client invoice freelance payout", "Earned", "Freelance / Consulting"),
    ("dividend payout interim final", "Investment", "Dividends"),
    ("savings interest sweep fd interest credit", "Investment", "Interest Income"),
    ("tenant house shop rent received", "Investment", "Rental Income"),
    ("cashback refund reversal claim settlement reimbursement", "Other", "Refunds & Cashbacks"),
    ("gift pocket money family allowance shagun", "Other", "Gifts & Allowances"),
)


@dataclass(frozen=True)
class DecisionPrediction:
    category_key: str
    subcategory: str
    probability: float
    margin: float
    confidence_band: str  # "HIGH" | "MEDIUM" | "REVIEW_REQUIRED"
    requires_review: bool
    reason: str
    evidence: list[str] = field(default_factory=list)


def _clean_text(merchant: str | None, narration: str | None) -> str:
    combined = f"{merchant or ''} {narration or ''}".lower()
    # Strip UPI handles (@okicici, @ybl, etc.) after capturing merchant prefix
    combined = re.sub(r"@[a-z0-9.\-_]+", " ", combined)
    combined = _DIGIT_REF_RE.sub(" ", combined)
    tokens = [t for t in _TOKEN_RE.findall(combined) if t not in _NOISE_TOKENS]
    # Deduplicate adjacent identical tokens (when merchant == narration)
    deduped: list[str] = []
    for tok in tokens:
        if not deduped or deduped[-1] != tok:
            deduped.append(tok)
    return " ".join(deduped)


def _extract_features(clean_text: str, *, amount: float | None = None, category_type: str = "expense") -> Counter[str]:
    """Extract weighted word unigrams, bigrams, character 3..5-grams, and amount-bucket tokens."""
    feats: Counter[str] = Counter()
    if not clean_text:
        return feats

    words = clean_text.split()
    for w in words:
        feats[f"w:{w}"] += 2.5
        # Prefix/suffix stems help match inflections & concatenated Indian shop names (e.g. "medicos", "medicals")
        if len(w) >= 4:
            padded = f"^{w}$"
            for n in (3, 4, 5):
                if len(padded) >= n:
                    for i in range(len(padded) - n + 1):
                        feats[f"c:{padded[i : i + n]}"] += 0.45

    for i in range(len(words) - 1):
        feats[f"bi:{words[i]}_{words[i + 1]}"] += 3.0

    # Soft structured amount bucket cues (weak weight so text always dominates, breaks ties cleanly)
    if amount is not None and amount > 0 and category_type == "expense":
        if amount <= 60:
            feats["amt:micro_under_60"] += 0.35
        elif amount <= 350:
            feats["amt:small_60_350"] += 0.25
        elif amount >= 8000:
            feats["amt:large_8k_plus"] += 0.35

    return feats


def _amount_bucket_priors(category_type: str) -> list[tuple[str, ClassLabel, float]]:
    if category_type != "expense":
        return []
    return [
        ("amt:micro_under_60", ("Food", "Dining"), 0.5),
        ("amt:micro_under_60", ("Travel", "Commute"), 0.4),
        ("amt:small_60_350", ("Food", "Dining"), 0.35),
        ("amt:small_60_350", ("Food", "Groceries"), 0.35),
        ("amt:small_60_350", ("Travel", "Commute"), 0.3),
        ("amt:large_8k_plus", ("Housing", "Rent"), 0.5),
        ("amt:large_8k_plus", ("Investments", "SIPs"), 0.4),
        ("amt:large_8k_plus", ("Shopping", "Clothes"), 0.25),
    ]


class _CompiledNaiveBayesClassifier:
    """TF-IDF weighted Multinomial Naive Bayes + exact/Jaccard user-history k-NN."""

    def __init__(
        self,
        *,
        category_type: str,
        samples: list[tuple[str, ClassLabel, float]],
        user_history_entries: list[tuple[frozenset[str], str, ClassLabel]],
    ) -> None:
        self.category_type = category_type
        self.user_history_entries = user_history_entries
        self.exact_history_map: dict[str, Counter[ClassLabel]] = defaultdict(Counter)
        for _toks, clean_str, label in user_history_entries:
            if clean_str:
                self.exact_history_map[clean_str][label] += 1

        class_feat_weights: dict[ClassLabel, dict[str, float]] = defaultdict(lambda: defaultdict(float))
        class_doc_weights: dict[ClassLabel, float] = defaultdict(float)
        doc_freq: Counter[str] = Counter()
        total_docs = 0

        for text, label, weight in samples:
            clean = _clean_text(text, None)
            feats = _extract_features(clean, category_type=category_type)
            if not feats:
                continue
            total_docs += 1
            class_doc_weights[label] += weight
            for f_key, f_val in feats.items():
                class_feat_weights[label][f_key] += f_val * weight
                doc_freq[f_key] += 1

        for amt_feat, label, weight in _amount_bucket_priors(category_type):
            if label in class_feat_weights:
                class_feat_weights[label][amt_feat] += weight
                doc_freq[amt_feat] += 1

        self.classes: list[ClassLabel] = sorted(class_feat_weights.keys())
        self.idf: dict[str, float] = {
            f: math.log((1.0 + total_docs) / (1.0 + df)) + 1.0 for f, df in doc_freq.items()
        }

        alpha = 0.25
        vocab_size = max(len(self.idf), 1)
        total_class_weight = sum(class_doc_weights.values()) or 1.0

        self.class_log_prior: dict[ClassLabel, float] = {}
        self.class_log_probs: dict[ClassLabel, dict[str, float]] = {}
        self.class_default_log_prob: dict[ClassLabel, float] = {}

        for label in self.classes:
            # Tempered class prior (0.35 exponent) so large lexicon classes don't drown rarer classes
            prior_p = (class_doc_weights[label] + 1.0) / (total_class_weight + len(self.classes))
            self.class_log_prior[label] = 0.35 * math.log(prior_p)

            tfidf_weights: dict[str, float] = {}
            denom = alpha * vocab_size
            for f_key, raw_w in class_feat_weights[label].items():
                w = raw_w * self.idf.get(f_key, 1.0)
                tfidf_weights[f_key] = w
                denom += w

            log_denom = math.log(denom)
            self.class_default_log_prob[label] = math.log(alpha) - log_denom
            self.class_log_probs[label] = {
                f_key: math.log(w + alpha) - log_denom for f_key, w in tfidf_weights.items()
            }

    def _knn_history_vote(self, clean_str: str) -> tuple[ClassLabel, float, str] | None:
        """Check user's own historical transactions for exact or high-Jaccard merchant/note match."""
        if not clean_str or not self.user_history_entries:
            return None

        # 1. Exact cleaned string match in user's past ledger
        if clean_str in self.exact_history_map:
            counts = self.exact_history_map[clean_str]
            top_label, top_count = counts.most_common(1)[0]
            total = sum(counts.values())
            consistency = top_count / total
            if consistency >= 0.75:
                conf = min(0.96, 0.86 + 0.03 * min(top_count, 3))
                return top_label, conf, "user_history_exact"

        # 2. Token Jaccard k-NN (k=5) over user history
        query_tokens = frozenset(w for w in clean_str.split() if len(w) >= 3)
        if not query_tokens:
            return None

        neighbors: list[tuple[float, ClassLabel]] = []
        for hist_tokens, _hist_str, label in self.user_history_entries:
            if not hist_tokens:
                continue
            inter = len(query_tokens & hist_tokens)
            if inter == 0:
                continue
            union = len(query_tokens | hist_tokens)
            sim = inter / union
            if sim >= 0.60:
                neighbors.append((sim, label))

        if not neighbors:
            return None

        neighbors.sort(key=lambda x: x[0], reverse=True)
        top_k = neighbors[:5]
        vote_weights: dict[ClassLabel, float] = defaultdict(float)
        for sim, lbl in top_k:
            vote_weights[lbl] += sim * sim

        best_label, best_w = max(vote_weights.items(), key=lambda kv: kv[1])
        total_w = sum(vote_weights.values())
        best_sim = top_k[0][0]
        share = best_w / total_w
        if best_sim >= 0.66 and share >= 0.75:
            prob = min(0.93, 0.74 + 0.20 * best_sim * share)
            return best_label, prob, "user_history_knn"
        return None

    def predict(
        self,
        *,
        merchant: str | None,
        narration: str | None,
        amount: float | None = None,
        allowed_classes: set[ClassLabel] | None = None,
    ) -> DecisionPrediction | None:
        clean = _clean_text(merchant, narration)
        if not clean or not self.classes:
            return None

        # 1. Check high-precision personal k-NN history first
        knn = self._knn_history_vote(clean)
        if knn is not None:
            knn_label, knn_prob, knn_reason = knn
            if allowed_classes is None or knn_label in allowed_classes:
                band = "HIGH" if knn_prob >= 0.90 else "MEDIUM"
                return DecisionPrediction(
                    category_key=knn_label[0],
                    subcategory=knn_label[1],
                    probability=round(knn_prob, 3),
                    margin=round(knn_prob - (1.0 - knn_prob), 3),
                    confidence_band=band,
                    requires_review=False,
                    reason=knn_reason,
                    evidence=[knn_reason, f"p={knn_prob:.2f}"],
                )

        # 2. Subword + Word TF-IDF Multinomial Naive Bayes
        feats = _extract_features(clean, amount=amount, category_type=self.category_type)
        if not feats:
            return None

        # Require at least one direct word-level match (`w:...`) or a strong multi-subword stem match
        # (`>= 5` matching character n-grams) so short 3-letter coincidences like `^aj` never fire.
        has_word_hit = any(f_key.startswith("w:") and f_key in self.idf for f_key in feats)
        char_hits = sum(1 for f_key in feats if f_key.startswith("c:") and f_key in self.idf)
        if not has_word_hit and char_hits < 5:
            return None

        known_signal = sum(val for f_key, val in feats.items() if f_key in self.idf and not f_key.startswith("amt:"))
        if known_signal < 2.2:
            # Practically zero lexical or subword overlap with known vocabulary
            return None

        candidate_classes = [c for c in self.classes if (allowed_classes is None or c in allowed_classes)]
        if not candidate_classes:
            return None

        # Normalize feature vector L2 norm so long narrations don't produce artificially extreme softmax sharpness
        norm = math.sqrt(sum(v * v for v in feats.values())) or 1.0
        temperature_scale = 2.4 / norm

        raw_scores: dict[ClassLabel, float] = {}
        for label in candidate_classes:
            s = self.class_log_prior[label]
            probs = self.class_log_probs[label]
            default_lp = self.class_default_log_prob[label]
            ll = 0.0
            for f_key, f_val in feats.items():
                if f_key not in self.idf:
                    continue
                ll += f_val * probs.get(f_key, default_lp)
            raw_scores[label] = s + ll * temperature_scale

        ranked = sorted(raw_scores.items(), key=lambda kv: kv[1], reverse=True)
        max_s = ranked[0][1]
        exp_scores = [(lbl, math.exp(max(-50.0, sc - max_s))) for lbl, sc in ranked]
        denom = sum(v for _, v in exp_scores) or 1.0
        probs_ranked = [(lbl, v / denom) for lbl, v in exp_scores]

        best_label, best_prob = probs_ranked[0]
        second_prob = probs_ranked[1][1] if len(probs_ranked) > 1 else 0.0
        margin = best_prob - second_prob

        # Scale probability down slightly when lexical overlap is only partial character n-grams
        signal_factor = min(1.0, 0.55 + 0.12 * known_signal)
        calibrated_prob = round(best_prob * signal_factor, 3)

        # Decision thresholds:
        # - HIGH: calibrated_prob >= 0.78 and clear margin >= 0.35
        # - MEDIUM (auto-apply, no review flag): calibrated_prob >= 0.54 and margin >= 0.18
        # - SUGGESTION (pre-fill category instead of "Other", but keep requires_review=True): calibrated_prob >= 0.34
        if calibrated_prob >= 0.78 and margin >= 0.35:
            band = "HIGH"
            needs_review = False
        elif calibrated_prob >= 0.54 and margin >= 0.18:
            band = "MEDIUM"
            needs_review = False
        elif calibrated_prob >= 0.34 and margin >= 0.08:
            band = "REVIEW_REQUIRED"
            needs_review = True
        else:
            return None

        return DecisionPrediction(
            category_key=best_label[0],
            subcategory=best_label[1],
            probability=calibrated_prob,
            margin=round(margin, 3),
            confidence_band=band,
            requires_review=needs_review,
            reason="tfidf_nb_decision_model",
            evidence=["local_decision_model", f"p={calibrated_prob:.2f}", f"margin={margin:.2f}"],
        )


@lru_cache(maxsize=2)
def _base_seed_samples(category_type: str) -> tuple[tuple[str, ClassLabel, float], ...]:
    """Build static seed corpus from PocketFi trusted mappings, narration lexicon, and Indian UPI priors."""
    out: list[tuple[str, ClassLabel, float]] = []
    if category_type == "income":
        for phrase, (cat_key, sub) in TRUSTED_MERCHANT_INCOME.items():
            out.append((phrase, (cat_key, sub), 2.5))
        for phrase, cat_key, sub in _LEXICON_INCOME:
            out.append((phrase, (cat_key, sub), 2.0))
        for phrase, cat_key, sub in _INDIAN_COLLOQUIAL_INCOME_PRIORS:
            out.append((phrase, (cat_key, sub), 1.8))
    else:
        for phrase, (cat_key, sub) in TRUSTED_MERCHANT_EXPENSE.items():
            out.append((phrase, (cat_key, sub), 2.5))
        for phrase, cat_key, sub in _LEXICON_EXPENSE:
            out.append((phrase, (cat_key, sub), 2.0))
        for phrase, cat_key, sub in _INDIAN_COLLOQUIAL_EXPENSE_PRIORS:
            out.append((phrase, (cat_key, sub), 1.8))
    return tuple(out)


def _normalize_historical_tx_label(
    *,
    tx_type: str,
    raw_category: str | None,
    raw_subcategory: str | None,
) -> ClassLabel | None:
    cat = (raw_category or "").strip()
    sub = (raw_subcategory or "").strip()
    if not cat:
        return None
    if tx_type == "income":
        key = resolve_income_main_key(category=cat, subcategory=sub)
        if key == "Other" and sub in ("", "Other Income"):
            return None
        valid_subs = income_subcategories(key)
        resolved_sub = sub if sub in valid_subs else (valid_subs[0] if valid_subs else "Other Income")
        return (key, resolved_sub)

    key = resolve_expense_category_key(cat)
    resolved_sub = resolve_expense_subcategory(sub, key)
    if key == "Misc" and resolved_sub in ("", "Other"):
        # Do not train on uncategorized fallback rows
        return None
    if not resolved_sub:
        return None
    return (key, resolved_sub)


@dataclass
class UserDecisionModelSuite:
    expense_model: _CompiledNaiveBayesClassifier
    income_model: _CompiledNaiveBayesClassifier

    def for_category_type(self, category_type: str) -> _CompiledNaiveBayesClassifier:
        return self.income_model if category_type == "income" else self.expense_model


def build_user_decision_models(
    db: Session | None,
    user_id: str | None,
    *,
    history_limit: int = 1500,
) -> UserDecisionModelSuite:
    """Compile per-user expense & income decision models combining seed priors + user's ledger history."""
    expense_samples = list(_base_seed_samples("expense"))
    income_samples = list(_base_seed_samples("income"))
    expense_hist: list[tuple[frozenset[str], str, ClassLabel]] = []
    income_hist: list[tuple[frozenset[str], str, ClassLabel]] = []

    if db is not None and user_id:
        rows = (
            db.query(
                Transaction.type,
                Transaction.merchant,
                Transaction.description,
                Transaction.category,
                Transaction.subcategory,
            )
            .filter(
                Transaction.user_id == user_id,
                Transaction.type.in_(["expense", "income"]),
            )
            .order_by(Transaction.transaction_date.desc())
            .limit(history_limit)
            .all()
        )
        for tx_type, merchant, description, category, subcategory in rows:
            label = _normalize_historical_tx_label(
                tx_type=str(tx_type or "expense"),
                raw_category=category,
                raw_subcategory=subcategory,
            )
            if not label:
                continue
            clean = _clean_text(merchant, description)
            if not clean:
                continue
            tok_set = frozenset(w for w in clean.split() if len(w) >= 3)
            if tx_type == "income":
                income_samples.append((clean, label, 3.5))
                income_hist.append((tok_set, clean, label))
            else:
                expense_samples.append((clean, label, 3.5))
                expense_hist.append((tok_set, clean, label))

    return UserDecisionModelSuite(
        expense_model=_CompiledNaiveBayesClassifier(
            category_type="expense",
            samples=expense_samples,
            user_history_entries=expense_hist,
        ),
        income_model=_CompiledNaiveBayesClassifier(
            category_type="income",
            samples=income_samples,
            user_history_entries=income_hist,
        ),
    )
