import React, { useEffect, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { Mail, Menu, Moon, Sun, X } from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import { RoutePath } from '../types';
import { applyPublicPageSeo } from '../website/publicSeo';
import { PUBLIC_SUPPORT_EMAIL } from '../website/publicContent';
import { Button } from './ui';

const HEADER_LINKS: { label: string; path: RoutePath }[] = [
  { label: 'Features', path: '/features' },
  { label: 'Pricing', path: '/pricing' },
  { label: 'Tools', path: '/tools' },
  { label: 'Learn', path: '/learn' },
  { label: 'Security', path: '/security' },
];

const FOOTER_PRODUCT: { label: string; path: RoutePath }[] = [
  { label: 'Home', path: '/' },
  { label: 'Features', path: '/features' },
  { label: 'Pricing', path: '/pricing' },
  { label: 'Calculators', path: '/tools' },
  { label: 'Learning Hub', path: '/learn' },
];

const FOOTER_COMPANY: { label: string; path: RoutePath }[] = [
  { label: 'About', path: '/about' },
  { label: 'Security & DPDP', path: '/security' },
  { label: 'FAQ', path: '/faq' },
  { label: 'Contact', path: '/contact' },
];

const FOOTER_LEGAL: { label: string; path: RoutePath }[] = [
  { label: 'Terms of Service', path: '/terms' },
  { label: 'Privacy Notice', path: '/privacy' },
  { label: 'Refund Policy', path: '/refund-policy' },
  { label: 'Cancellation Policy', path: '/cancellation-policy' },
];

export function PublicLayout({ children }: { children: React.ReactNode }) {
  const { route, navigate, setTheme, state } = usePocketFi();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const isHome = route.path === '/';

  useEffect(() => {
    applyPublicPageSeo(route.path);
  }, [route.path]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 18);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const isDark =
    state.theme === 'dark' ||
    (state.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const go = (path: RoutePath) => {
    setMobileOpen(false);
    navigate(path);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleTheme = () => {
    setTheme(isDark ? 'light' : 'dark');
  };

  const isActive = (path: RoutePath) =>
    path === '/' ? route.path === '/' : route.path === path || route.path.startsWith(`${path}/`);

  const useDarkNav = isHome || isDark;

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={`min-h-[100dvh] flex flex-col ${
          isHome
            ? 'bg-[#070a09] text-zinc-100'
            : 'bg-[#f8f9fa] dark:bg-[#070a09] text-zinc-900 dark:text-zinc-100'
        }`}
      >
        {/* Floating 3-zone top navigation */}
        <header className="fixed top-0 inset-x-0 z-40 px-3 sm:px-6 pt-3 pointer-events-none">
          <div
            className={`pointer-events-auto max-w-6xl mx-auto h-14 px-4 sm:px-5 rounded-2xl flex items-center justify-between gap-8 transition-all duration-200 ${
              useDarkNav
                ? `pf-glass-nav-dark border ${
                    scrolled ? 'border-white/12 shadow-2xl shadow-black/45' : 'border-white/[0.08]'
                  }`
                : `pf-glass-nav-light border ${
                    scrolled ? 'border-zinc-200 shadow-lg shadow-zinc-900/5' : 'border-zinc-200/80'
                  }`
            }`}
          >
            {/* Zone 1: Single-line brand wordmark */}
            <button
              type="button"
              onClick={() => go('/')}
              className="inline-flex items-center gap-2.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <span className="h-7 w-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center font-display font-bold text-xs">
                P
              </span>
              <span
                className={`font-display text-base font-bold tracking-tight ${
                  useDarkNav ? 'text-zinc-50' : 'text-zinc-900'
                }`}
              >
                PocketFi
              </span>
            </button>

            {/* Zone 2: Clean single-line navigation links */}
            <nav className="hidden md:flex items-center gap-6" aria-label="Public navigation">
              {HEADER_LINKS.map((link) => {
                const active = isActive(link.path);
                return (
                  <button
                    key={link.path}
                    type="button"
                    onClick={() => go(link.path)}
                    className={`relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      useDarkNav
                        ? active
                          ? 'text-emerald-400'
                          : 'text-zinc-300 hover:text-white'
                        : active
                          ? 'text-emerald-700'
                          : 'text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    {link.label}
                  </button>
                );
              })}
            </nav>

            {/* Zone 3: Primary action + compact utilities */}
            <div className="flex items-center gap-2 shrink-0">
              {!isHome && (
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label="Toggle theme"
                  className={`h-8 w-8 inline-flex items-center justify-center rounded-lg border cursor-pointer transition-colors ${
                    useDarkNav
                      ? 'border-white/10 text-zinc-300 hover:text-white hover:bg-white/5'
                      : 'border-zinc-200 text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
                  }`}
                >
                  {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                </button>
              )}

              <div className="hidden sm:flex items-center gap-2">
                {state.authenticated ? (
                  <Button
                    size="sm"
                    onClick={() => go('/app/overview')}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap shrink-0"
                  >
                    Open App
                  </Button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => go('/app/login')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        useDarkNav
                          ? 'text-zinc-200 hover:text-white hover:bg-white/10'
                          : 'text-zinc-700 hover:text-zinc-900 hover:bg-zinc-100'
                      }`}
                    >
                      Log in
                    </button>
                    <Button
                      size="sm"
                      onClick={() => go('/app/signup')}
                      className="bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap shrink-0"
                    >
                      Start Free
                    </Button>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={() => setMobileOpen((v) => !v)}
                aria-label="Toggle menu"
                className={`md:hidden h-8 w-8 inline-flex items-center justify-center rounded-lg border cursor-pointer ${
                  useDarkNav
                    ? 'border-white/10 text-zinc-200 hover:bg-white/5'
                    : 'border-zinc-200 text-zinc-700 hover:bg-zinc-100'
                }`}
              >
                {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {mobileOpen && (
            <div
              className={`pointer-events-auto md:hidden max-w-6xl mx-auto mt-2 rounded-2xl border p-4 space-y-1.5 shadow-2xl ${
                useDarkNav
                  ? 'bg-[#0b100f] border-white/12 text-zinc-100'
                  : 'bg-white border-zinc-200 text-zinc-900'
              }`}
            >
              {HEADER_LINKS.map((link) => (
                <button
                  key={link.path}
                  type="button"
                  onClick={() => go(link.path)}
                  className={`block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium cursor-pointer ${
                    isActive(link.path)
                      ? useDarkNav
                        ? 'bg-emerald-950/70 text-emerald-400'
                        : 'bg-emerald-50 text-emerald-700'
                      : useDarkNav
                        ? 'text-zinc-300 hover:bg-white/5'
                        : 'text-zinc-600 hover:bg-zinc-100'
                  }`}
                >
                  {link.label}
                </button>
              ))}
              <div
                className={`pt-2.5 mt-2 border-t flex flex-col gap-2 ${
                  useDarkNav ? 'border-white/10' : 'border-zinc-200'
                }`}
              >
                {state.authenticated ? (
                  <Button
                    className="w-full bg-emerald-600 hover:bg-emerald-500 text-white"
                    size="sm"
                    onClick={() => go('/app/overview')}
                  >
                    Open App
                  </Button>
                ) : (
                  <>
                    <Button
                      className={`w-full ${
                        useDarkNav ? 'bg-transparent border-white/15 text-zinc-200 hover:bg-white/5' : ''
                      }`}
                      variant="secondary"
                      size="sm"
                      onClick={() => go('/app/login')}
                    >
                      Sign in
                    </Button>
                    <Button
                      className="w-full bg-emerald-600 hover:bg-emerald-500 text-white"
                      size="sm"
                      onClick={() => go('/app/signup')}
                    >
                      Start Free
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}
        </header>

        {/* Home renders full-bleed alternating dark/light bands; inner pages stay neatly contained */}
        {isHome ? (
          <main className="flex-1 w-full">{children}</main>
        ) : (
          <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-28 pb-16">
            {children}
          </main>
        )}

        {/* Quiet dark obsidian footer */}
        <footer className="border-t border-white/[0.08] bg-[#070a09] text-zinc-300">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-8">
              <div className="col-span-2 sm:col-span-1 space-y-3">
                <div className="inline-flex items-center gap-2">
                  <span className="h-7 w-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center font-display font-bold text-xs">
                    P
                  </span>
                  <span className="font-display font-bold text-sm text-zinc-100">PocketFi</span>
                </div>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Calm personal finance, sub-category budgeting, and probabilistic FIRE planning built for Indian households.
                </p>
                <a
                  href={`mailto:${PUBLIC_SUPPORT_EMAIL}`}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:underline"
                >
                  <Mail className="h-3.5 w-3.5" />
                  {PUBLIC_SUPPORT_EMAIL}
                </a>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-zinc-200">Product</h3>
                <ul className="space-y-2">
                  {FOOTER_PRODUCT.map((item) => (
                    <li key={item.path}>
                      <button
                        type="button"
                        onClick={() => go(item.path)}
                        className="text-xs text-zinc-400 hover:text-zinc-100 cursor-pointer"
                      >
                        {item.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-zinc-200">Company</h3>
                <ul className="space-y-2">
                  {FOOTER_COMPANY.map((item) => (
                    <li key={item.path}>
                      <button
                        type="button"
                        onClick={() => go(item.path)}
                        className="text-xs text-zinc-400 hover:text-zinc-100 cursor-pointer"
                      >
                        {item.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-zinc-200">Legal</h3>
                <ul className="space-y-2">
                  {FOOTER_LEGAL.map((item) => (
                    <li key={item.path}>
                      <button
                        type="button"
                        onClick={() => go(item.path)}
                        className="text-xs text-zinc-400 hover:text-zinc-100 cursor-pointer"
                      >
                        {item.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="mt-10 pt-6 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-zinc-500">
              <span>© {new Date().getFullYear()} PocketFi. Manual tracking &amp; CSV/XLSX import only.</span>
              <span>Informational planning tool · Not SEBI-registered advice</span>
            </div>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
