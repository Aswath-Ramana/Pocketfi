import { PUBLIC_CALC_META } from '../mocks/marketingData';
import { FAQ_SECTIONS, PUBLIC_SUPPORT_EMAIL } from './publicContent';

const STATIC_SEO: Record<string, { title: string; description: string }> = {
  '/': {
    title: 'PocketFi — Personal Finance, Portfolio & FIRE Planner',
    description:
      'Track spending, sub-category budgets, goals, net worth, and Monte Carlo FIRE plans in INR with PocketFi.',
  },
  '/features': {
    title: 'PocketFi Features — Track, Budget, Plan, Understand & Learn',
    description:
      'Explore PocketFi ledger, 50/30/20 sub-category budgeting, goals, Monte Carlo FIRE planning, and Arthur AI.',
  },
  '/pricing': {
    title: 'PocketFi Pricing — Free, ₹49/mo, ₹499/yr & ₹999 Lifetime',
    description:
      'Start free with 10 accounts and 7 budget categories. Upgrade to Pro for ₹49/month, ₹499/year, or ₹999 lifetime.',
  },
  '/security': {
    title: 'PocketFi Security & DPDP Privacy Controls',
    description:
      'How PocketFi protects your account with local statement parsing, privacy masking, and DPDP controls.',
  },
  '/about': {
    title: 'About PocketFi — Calm Personal Finance for India',
    description:
      'Why PocketFi exists, our 7-point product philosophy, and how we help Indian households plan with clarity.',
  },
  '/contact': {
    title: 'Contact PocketFi — Support & Privacy Inquiries',
    description:
      'Reach PocketFi support at support@pocketfi.in for account, billing, technical, and DPDP privacy questions.',
  },
  '/faq': {
    title: 'PocketFi FAQ — Accounts, Budgeting, Arthur AI & Pro Plans',
    description:
      'Answers about PocketFi free limits, ₹49/₹499/₹999 Pro pricing, Arthur AI, and DPDP data controls.',
  },
  '/terms': {
    title: 'PocketFi Terms of Service',
    description: 'Terms governing use of the PocketFi personal finance platform.',
  },
  '/privacy': {
    title: 'PocketFi Privacy Notice (DPDP-Aligned)',
    description:
      'How PocketFi collects, retains, masks, exports, and deletes personal and financial information under DPDP.',
  },
  '/refund-policy': {
    title: 'PocketFi Refund Policy',
    description: '7-day prorated annual and 7-day lifetime refund eligibility for PocketFi Pro.',
  },
  '/cancellation-policy': {
    title: 'PocketFi Cancellation Policy',
    description: 'Cancel PocketFi Pro anytime in Settings; access continues until period end.',
  },
  '/tools': {
    title: 'Free Financial Calculators — PocketFi Tools',
    description:
      'FIRE, SIP, Step-Up SIP, Goal, EMI, Emergency Fund, Net Worth, Asset Allocation, Retirement, and Health Check calculators.',
  },
  '/learn': {
    title: 'PocketFi Learning Hub — Personal Finance Guides',
    description:
      'Practical guides on budgeting, asset allocation, Indian taxation, and reaching FIRE calmly.',
  },
};

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  let el = document.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertJsonLd(id: string, data: Record<string, unknown> | null): void {
  const existing = document.getElementById(id);
  if (!data) {
    existing?.remove();
    return;
  }
  const script = existing ?? document.createElement('script');
  script.id = id;
  script.setAttribute('type', 'application/ld+json');
  script.textContent = JSON.stringify(data);
  if (!existing) {
    document.head.appendChild(script);
  }
}

export function applyPublicPageSeo(pathname: string): void {
  if (typeof document === 'undefined') return;

  let meta = STATIC_SEO[pathname];
  if (!meta && pathname.startsWith('/tools/')) {
    const slug = pathname.slice('/tools/'.length);
    const calc = PUBLIC_CALC_META.find((c) => c.slug === slug);
    if (calc) {
      meta = {
        title: `${calc.title} — PocketFi`,
        description: calc.description,
      };
    }
  }
  if (!meta && pathname.startsWith('/learn/')) {
    meta = {
      title: 'Learning Guide — PocketFi Learn',
      description: 'Practical personal finance guide from PocketFi Learning Hub.',
    };
  }
  if (!meta) {
    meta = {
      title: 'PocketFi — Personal Finance, Portfolio & FIRE Planner',
      description: 'Track spending, budgets, portfolio, and FIRE planning in INR.',
    };
  }

  document.title = meta.title;
  upsertMeta('name', 'description', meta.description);
  upsertMeta('property', 'og:title', meta.title);
  upsertMeta('property', 'og:description', meta.description);
  upsertMeta('property', 'og:type', 'website');

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  if (origin) {
    const canonicalUrl = `${origin}/#${pathname}`;
    upsertMeta('property', 'og:url', canonicalUrl);
    let canonical = document.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', canonicalUrl);
  }

  upsertJsonLd('pocketfi-org-jsonld', {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'PocketFi',
    url: origin || 'https://pocketfi.in',
    email: PUBLIC_SUPPORT_EMAIL,
  });

  if (pathname === '/faq') {
    upsertJsonLd('pocketfi-faq-jsonld', {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: FAQ_SECTIONS.flatMap((section) =>
        section.items.map((item) => ({
          '@type': 'Question',
          name: item.q,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.a,
          },
        }))
      ),
    });
  } else {
    upsertJsonLd('pocketfi-faq-jsonld', null);
  }
}
