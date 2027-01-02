import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calculator,
  Compass,
  Flame,
  Landmark,
  PieChart,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { PUBLIC_ARTICLES, PUBLIC_CALC_META } from '../mocks/marketingData';
import { usePocketFi } from '../store/PocketFiContext';
import { CalcSlug } from '../types';
import { CalculatorWorkbench } from '../components/CalculatorWorkbench';
import { Button, Card } from '../components/ui';
import { formatDateShort } from '../utils/format';
import {
  PublicLearnLessonDetail,
  PublicLearnLessonSummary,
  fetchPublicLearnLesson,
  fetchPublicLearnLessons,
  trackPublicAnalyticsEvent,
} from '../services/api/publicApi';

function SavePlanCta({ calculator }: { calculator?: string }) {
  const { navigate } = usePocketFi();

  return (
    <Card className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/50 dark:bg-emerald-950/25">
      <div className="flex items-start gap-3 min-w-0">
        <div className="h-9 w-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
          <Sparkles className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Save this plan — create free account
          </div>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
            Track up to 10 accounts, 7 budget categories, and 2 goals free.
          </p>
        </div>
      </div>
      <Button
        size="sm"
        className="shrink-0"
        onClick={() => {
          trackPublicAnalyticsEvent('tools_cta_clicked', calculator ? { calculator } : undefined);
          navigate('/app/signup');
        }}
      >
        Start Free
      </Button>
    </Card>
  );
}

export function PublicToolsHubPage() {
  const { navigate } = usePocketFi();

  return (
    <div className="space-y-8">
      <div className="max-w-2xl space-y-2">
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">Financial Calculators</h1>
        <p className="text-sm sm:text-base text-zinc-500 dark:text-zinc-400">
          Ten interactive Indian personal finance calculators with INR / Lakh / Crore breakdowns.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {PUBLIC_CALC_META.map((calc, idx) => {
          const CALC_ICONS = [
            Flame,
            TrendingUp,
            Sparkles,
            Activity,
            Target,
            Landmark,
            Wallet,
            ShieldCheck,
            PieChart,
            Compass,
          ];
          const Icon = CALC_ICONS[idx % CALC_ICONS.length] ?? Calculator;
          return (
          <Card key={calc.slug} className="p-4 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="h-9 w-9 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#090d12] flex items-center justify-center text-emerald-500">
                <Icon className="h-4 w-4" />
              </div>
              <h2 className="text-sm font-semibold pt-1">{calc.shortTitle}</h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed line-clamp-3">{calc.description}</p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => navigate(`/tools/${calc.slug}`)}>
              Launch
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Card>
          );
        })}
      </div>

      <SavePlanCta />
    </div>
  );
}

export function PublicCalculatorDetailPage({ slug }: { slug: CalcSlug }) {
  const { navigate, state, markPublicCalcUsed } = usePocketFi();
  const meta = PUBLIC_CALC_META.find((c) => c.slug === slug) ?? PUBLIC_CALC_META[0];

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => navigate('/tools')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to all calculators
        </button>
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">{meta.title}</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">{meta.description}</p>
        </div>
      </div>

      <CalculatorWorkbench
        active={meta.id}
        seedExpenses={state.fireFacts.monthlyExpenses}
        seedAge={state.fireFacts.currentAge}
        seedRetireAge={state.fireFacts.targetRetirementAge}
        onInteract={() => {
          markPublicCalcUsed();
          trackPublicAnalyticsEvent('public_calculator_used', { calculator: meta.slug });
        }}
      />

      <SavePlanCta calculator={meta.slug} />

      <div className="space-y-3 pt-4 border-t border-zinc-200 dark:border-zinc-800">
        <h2 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">More Calculators</h2>
        <div className="flex flex-wrap gap-2">
          {PUBLIC_CALC_META.filter((c) => c.slug !== meta.slug).map((c) => (
            <Button key={c.slug} variant="ghost" size="sm" onClick={() => navigate(`/tools/${c.slug}`)}>
              {c.shortTitle}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function PublicLearnHubPage() {
  const { navigate } = usePocketFi();
  const [lessons, setLessons] = useState<PublicLearnLessonSummary[]>(
    PUBLIC_ARTICLES.map((a) => ({
      slug: a.slug,
      title: a.title,
      category: a.topic,
      summary: a.summary,
      readMinutes: a.readMinutes,
    }))
  );

  useEffect(() => {
    let active = true;
    void fetchPublicLearnLessons().then((res) => {
      if (!active || res.lessons.length === 0) return;
      setLessons((prev) => {
        const seen = new Set<string>();
        const merged: PublicLearnLessonSummary[] = [];
        for (const item of [...res.lessons, ...prev]) {
          if (!item.slug || seen.has(item.slug)) continue;
          seen.add(item.slug);
          merged.push(item);
        }
        return merged;
      });
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-8">
      <div className="max-w-2xl space-y-2">
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">Learning Hub</h1>
        <p className="text-sm sm:text-base text-zinc-500 dark:text-zinc-400">
          Practical guides on budgeting, asset allocation, Indian taxation, and reaching FIRE calmly.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {lessons.map((lesson) => (
          <Card key={lesson.slug} className="p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                  <BookOpen className="h-3.5 w-3.5" />
                  {lesson.category}
                </span>
                <span className="font-mono">{lesson.readMinutes} min</span>
              </div>
              <h2 className="text-base font-semibold">{lesson.title}</h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">{lesson.summary}</p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => navigate(`/learn/${lesson.slug}`)}>
              Read article
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Card>
        ))}
      </div>

      <SavePlanCta />
    </div>
  );
}

export function PublicArticleDetailPage({ slug }: { slug: string }) {
  const { navigate } = usePocketFi();
  const staticArticle = PUBLIC_ARTICLES.find((a) => a.slug === slug);
  const [remoteArticle, setRemoteArticle] = useState<PublicLearnLessonDetail | null>(null);
  const [loadingRemote, setLoadingRemote] = useState(!staticArticle);

  useEffect(() => {
    if (staticArticle) {
      setRemoteArticle(null);
      setLoadingRemote(false);
      trackPublicAnalyticsEvent('learn_article_viewed', { slug });
      return;
    }
    let active = true;
    setLoadingRemote(true);
    void fetchPublicLearnLesson(slug).then((res) => {
      if (!active) return;
      setRemoteArticle(res);
      setLoadingRemote(false);
      if (res) trackPublicAnalyticsEvent('learn_article_viewed', { slug });
    });
    return () => {
      active = false;
    };
  }, [staticArticle, slug]);

  const article = staticArticle ?? remoteArticle;

  if (loadingRemote) {
    return (
      <Card className="p-8 text-center space-y-3 max-w-lg mx-auto">
        <div className="text-sm font-medium text-zinc-700 dark:text-zinc-300">Loading guide…</div>
      </Card>
    );
  }

  if (!article) {
    return (
      <Card className="p-8 text-center space-y-3 max-w-lg mx-auto">
        <h1 className="text-lg font-semibold">Article not found</h1>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          The guide you requested could not be found. Browse all available articles below.
        </p>
        <Button size="sm" onClick={() => navigate('/learn')}>
          Back to Learning Hub
        </Button>
      </Card>
    );
  }

  return (
    <article className="max-w-3xl mx-auto space-y-6">
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => navigate('/learn')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Learning Hub
        </button>
        <div className="flex items-center gap-3 text-xs text-zinc-500 dark:text-zinc-400">
          <span className="font-medium text-emerald-700 dark:text-emerald-400">{article.topic}</span>
          <span>·</span>
          <span>{article.readMinutes} min read</span>
          <span>·</span>
          <span>Published {formatDateShort(article.publishedAt)}</span>
        </div>
        <h1 className="font-display text-3xl font-bold tracking-tight">{article.title}</h1>
        <p className="text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">{article.summary}</p>
      </div>

      {article.body.length > 0 && (
        <Card className="p-6 space-y-3">
          {article.body.map((para, idx) => (
            <p key={idx} className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
              {para}
            </p>
          ))}
        </Card>
      )}

      {article.keyPoints.length > 0 && (
        <Card className="p-6 space-y-4">
          <h2 className="text-base font-semibold">Key Takeaways</h2>
          <ul className="space-y-2.5 text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed list-disc pl-5">
            {article.keyPoints.map((point: string) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </Card>
      )}

      {article.example && (
        <Card className="p-5 space-y-1.5 bg-zinc-50 dark:bg-zinc-900/60">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Example
          </h3>
          <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">{article.example}</p>
        </Card>
      )}

      <SavePlanCta />
    </article>
  );
}
