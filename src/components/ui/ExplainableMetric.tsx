import React, { useEffect, useRef, useState } from 'react';
import { Info } from 'lucide-react';

export interface MetricBreakdownLine {
  label: string;
  value: string;
  tone?: 'positive' | 'negative' | 'neutral' | 'total';
}

export function ExplainableMetric({
  label,
  value,
  delta,
  deltaTone = 'neutral',
  sublabel,
  formulaTitle,
  breakdown,
  footnote,
  className = '',
}: {
  label: string;
  value: string;
  delta?: string;
  deltaTone?: 'positive' | 'negative' | 'neutral' | 'warning';
  sublabel?: string;
  formulaTitle?: string;
  breakdown: MetricBreakdownLine[];
  footnote?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const deltaClass =
    deltaTone === 'positive'
      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400 border-emerald-200/70 dark:border-emerald-500/20'
      : deltaTone === 'negative'
        ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400 border-rose-200/70 dark:border-rose-500/20'
        : deltaTone === 'warning'
          ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400 border-amber-200/70 dark:border-amber-500/20'
          : 'bg-zinc-100 text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300 border-zinc-200/70 dark:border-white/[0.08]';

  return (
    <div
      ref={rootRef}
      className={`relative rounded-xl border border-zinc-200 dark:border-white/[0.07] bg-white dark:bg-[#111822] p-4 sm:p-5 transition-colors hover:border-zinc-300 dark:hover:border-white/[0.12] ${className}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400 truncate">
          {label}
        </span>
        <button
          type="button"
          aria-label={`Explain ${label}`}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="p-1 -m-1 rounded-md text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer shrink-0"
        >
          <Info className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-2 font-mono pf-num text-2xl sm:text-[1.7rem] font-semibold tracking-tight text-zinc-900 dark:text-zinc-50 leading-none">
        {value}
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-2 min-h-[20px]">
        {delta && (
          <span
            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium font-mono pf-num whitespace-nowrap ${deltaClass}`}
          >
            {delta}
          </span>
        )}
        {sublabel && (
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
            {sublabel}
          </span>
        )}
      </div>

      {open && (
        <div
          role="tooltip"
          className="absolute left-0 right-0 sm:right-auto sm:w-72 top-full mt-2 z-30 rounded-xl border border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#182230] shadow-xl p-3.5 text-xs"
        >
          {formulaTitle && (
            <div className="font-semibold text-zinc-900 dark:text-zinc-100 mb-2">
              {formulaTitle}
            </div>
          )}
          <div className="space-y-1.5">
            {breakdown.map((line) => (
              <div
                key={line.label}
                className={`flex items-center justify-between gap-3 ${
                  line.tone === 'total'
                    ? 'pt-1.5 mt-1.5 border-t border-zinc-200 dark:border-white/[0.1] font-semibold'
                    : ''
                }`}
              >
                <span className="text-zinc-600 dark:text-zinc-300 truncate">{line.label}</span>
                <span
                  className={`font-mono pf-num shrink-0 ${
                    line.tone === 'positive'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : line.tone === 'negative'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-zinc-900 dark:text-zinc-100'
                  }`}
                >
                  {line.value}
                </span>
              </div>
            ))}
          </div>
          {footnote && (
            <p className="mt-2 pt-2 border-t border-zinc-100 dark:border-white/[0.06] text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
              {footnote}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
