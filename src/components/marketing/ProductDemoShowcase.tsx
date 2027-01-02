import React, { useEffect, useState } from 'react';
import { Check, Maximize2, X } from 'lucide-react';

export interface DemoShowcaseTab {
  id: string;
  label: string;
  url: string;
  image: string;
  takeaway: string;
  highlights: string[];
}

const DEMO_TABS: DemoShowcaseTab[] = [
  {
    id: 'overview',
    label: 'Overview',
    url: 'pocketfi.in/app/overview',
    image: '/images/demo/overview.png',
    takeaway: 'Know your Net Worth, Safe to Spend buffer, and monthly spending pace in under five seconds.',
    highlights: ['Explainable formula popovers', 'Daily spending pace curve', 'Cash-flow Sankey flow'],
  },
  {
    id: 'ledger',
    label: 'Ledger',
    url: 'pocketfi.in/app/ledger',
    image: '/images/demo/ledger.png',
    takeaway: 'Triage new transactions in one click and review filtered cash-flow trends side by side.',
    highlights: ['Needs Review inbox', 'Inline math amount entry', 'Filtered summary bar'],
  },
  {
    id: 'budget',
    label: 'Budget',
    url: 'pocketfi.in/app/budget',
    image: '/images/demo/budget.png',
    takeaway: 'Track 50/30/20 allocation with calendar-day pace ticks and annual sinking-fund envelopes.',
    highlights: ['Today pace hairline ticks', 'Compact / Detailed toggle', 'Sinking fund rollovers'],
  },
  {
    id: 'portfolio',
    label: 'Portfolio',
    url: 'pocketfi.in/app/assets',
    image: '/images/demo/portfolio.png',
    takeaway: 'See your full Indian balance sheet split across Liquid Cash, Market Investments, and Locked wealth.',
    highlights: ['Liquidity breakdown bar', 'Unrealized gain/loss pills', '2-click balance updates'],
  },
  {
    id: 'fire',
    label: 'FIRE Studio',
    url: 'pocketfi.in/app/fire',
    image: '/images/demo/fire.png',
    takeaway: 'Stress-test early retirement odds live with Monte Carlo bands, milestone pins, and SIP boosts.',
    highlights: ['Live Age/SIP/Return sliders', 'Goal & debt-free pins', '+₹10K/mo compare card'],
  },
  {
    id: 'arthur',
    label: 'Arthur AI',
    url: 'pocketfi.in/app/arthur',
    image: '/images/demo/arthur.png',
    takeaway: 'Chat with a grounded 2-pane copilot that drafts confirmable proposals before changing anything.',
    highlights: ['Grounded context strip', 'Analyst / Coach tone', 'Confirmable action cards'],
  },
];

export function ProductDemoShowcase({
  heading = 'Inside PocketFi',
  subheading = 'Explore the real workspace designed for daily clarity across INR cashflow, Indian investments, and FIRE planning.',
  className = '',
}: {
  heading?: string;
  subheading?: string;
  className?: string;
}) {
  const [activeId, setActiveId] = useState<string>(DEMO_TABS[0].id);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const active = DEMO_TABS.find((t) => t.id === activeId) ?? DEMO_TABS[0];
  const isMissing = Boolean(failedImages[active.id]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxOpen]);

  return (
    <section className={`space-y-6 ${className}`}>
      <div className="text-center max-w-2xl mx-auto space-y-2">
        <span className="inline-flex items-center rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-[11px] font-medium text-emerald-400">
          Real Product Preview
        </span>
        <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
          {heading}
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
          {subheading}
        </p>
      </div>

      {/* 6 Pill Tabs */}
      <div className="flex items-center justify-start sm:justify-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {DEMO_TABS.map((tab) => {
          const isSelected = tab.id === active.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveId(tab.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer border ${
                isSelected
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : 'bg-white dark:bg-[#111822] text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-white/[0.08] hover:border-zinc-400 dark:hover:border-white/[0.2]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Browser-Window Chrome + Screenshot Stage */}
      <div className="rounded-2xl border border-zinc-200 dark:border-white/[0.1] bg-[#0b1017] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-white/[0.08] bg-[#111822]">
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-amber-500/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/80" />
          </div>
          <div className="font-mono text-[11px] text-zinc-400 bg-[#090d12] border border-white/[0.08] rounded-md px-3 py-0.5 truncate max-w-[60%]">
            {active.url}
          </div>
          <button
            type="button"
            disabled={isMissing}
            onClick={() => setLightboxOpen(true)}
            aria-label={`Expand ${active.label} screenshot`}
            className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-white disabled:opacity-40 cursor-pointer shrink-0"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Expand</span>
          </button>
        </div>

        <div
          className={`relative bg-[#090d12] ${!isMissing ? 'cursor-zoom-in' : ''}`}
          onClick={() => {
            if (!isMissing) setLightboxOpen(true);
          }}
        >
          {isMissing ? (
            <div className="aspect-[16/10] flex flex-col items-center justify-center p-8 text-center space-y-3">
              <div className="text-sm font-semibold text-zinc-100">{active.label} Preview</div>
              <p className="text-xs text-zinc-400 max-w-md">{active.takeaway}</p>
              <div className="text-[11px] font-mono text-zinc-500">
                Run <span className="text-emerald-400">node scripts/capture_demo_screenshots.mjs</span> to generate real captures.
              </div>
            </div>
          ) : (
            <img
              key={active.image}
              src={active.image}
              alt={`PocketFi ${active.label} workspace screenshot`}
              loading={active.id === DEMO_TABS[0].id ? 'eager' : 'lazy'}
              decoding="async"
              onError={() => setFailedImages((prev) => ({ ...prev, [active.id]: true }))}
              className="w-full h-auto block aspect-[16/10] object-cover object-top transition-opacity duration-300"
            />
          )}
        </div>
      </div>

      {/* Takeaway + 3 Highlight Chips */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 px-1">
        <p className="text-sm text-zinc-600 dark:text-zinc-300 max-w-2xl leading-relaxed">
          {active.takeaway}
        </p>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {active.highlights.map((chip) => (
            <span
              key={chip}
              className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#111822] px-2.5 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300"
            >
              <Check className="h-3 w-3 text-emerald-500 shrink-0" />
              {chip}
            </span>
          ))}
        </div>
      </div>

      {/* Full-Screen Lightbox */}
      {lightboxOpen && !isMissing && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 sm:p-8"
          onClick={() => setLightboxOpen(false)}
        >
          <div
            className="relative w-full max-w-6xl rounded-2xl border border-white/15 bg-[#090d12] overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 bg-[#111822]">
              <span className="text-xs font-medium text-zinc-200">
                {active.label} — <span className="font-mono text-zinc-400">{active.url}</span>
              </span>
              <button
                type="button"
                aria-label="Close fullscreen preview"
                onClick={() => setLightboxOpen(false)}
                className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={active.image}
              alt={`PocketFi ${active.label} full-screen preview`}
              className="w-full max-h-[82vh] object-contain bg-[#090d12]"
            />
          </div>
        </div>
      )}
    </section>
  );
}
