import { useState } from 'react';
import { ClerkAppProvider } from './components/ClerkWrapper';
import { PocketFiProvider, usePocketFi } from './store/PocketFiContext';
import { AppShell } from './components/AppShell';
import { PublicLayout } from './components/PublicLayout';
import { CommandPalette, QuickAddSheet, ToastViewport } from './components/Overlays';
import { TransactionModal, SmsParserModal } from './components/TransactionModal';
import { PaywallModal } from './components/BillingWidgets';
import { QuickAssetModal, QuickGoalModal } from './components/GlobalFloatingWidgets';
import { OverviewPage } from './pages/OverviewPage';
import { AssetsPage } from './pages/AssetsPage';
import { LedgerPage } from './pages/LedgerPage';
import { BudgetPage } from './pages/BudgetPage';
import { GoalsFirePage } from './pages/GoalsFirePage';
import { ArthurPage } from './pages/ArthurPage';
import { ImportPage } from './pages/ImportPage';
import { CalculatorsPage } from './pages/CalculatorsPage';
import { LearningPage } from './pages/LearningPage';
import { SettingsPage } from './pages/SettingsPage';
import { FeedbackPage } from './pages/FeedbackPage';
import { HelpCenterPage } from './pages/HelpCenterPage';
import { AdminPage } from './pages/AdminPage';
import {
  AboutPage,
  ContactPage,
  FaqPage,
  FeaturesPage,
  LegalPage,
  NotFoundPage,
  PricingPage,
  SecurityPage,
} from './pages/PublicMarketingPages';
import { HomeLandingPage } from './pages/public/HomeLandingPage';
import {
  PublicArticleDetailPage,
  PublicCalculatorDetailPage,
  PublicLearnHubPage,
  PublicToolsHubPage,
} from './pages/PublicContentPages';
import { BillingResultPage } from './pages/BillingResultPage';
import {
  LoginPage,
  OnboardingPage,
  SignupPage,
  SsoCallbackPage,
} from './pages/StandalonePages';
import { CalcSlug, Transaction } from './types';

function PocketFiRouter() {
  const { state, authBootstrapped, route, globalModal, setGlobalModal } = usePocketFi();
  const [smsDraft, setSmsDraft] = useState<Partial<Transaction> | null>(null);

  const isStandalone =
    route.path === '/app/login' ||
    route.path === '/app/signup' ||
    route.path === '/app/onboarding' ||
    route.path === '/app/sso/callback' ||
    route.path === '/app/billing/success' ||
    route.path === '/app/billing/failure' ||
    route.path === '/app/billing/pending';

  if (isStandalone) {
    return (
      <>
        {route.path === '/app/login' && <LoginPage />}
        {route.path === '/app/signup' && <SignupPage />}
        {route.path === '/app/onboarding' && <OnboardingPage />}
        {route.path === '/app/sso/callback' && <SsoCallbackPage />}
        {route.path === '/app/billing/success' && <BillingResultPage status="success" />}
        {route.path === '/app/billing/failure' && <BillingResultPage status="failure" />}
        {route.path === '/app/billing/pending' && <BillingResultPage status="pending" />}
        <ToastViewport />
      </>
    );
  }

  const isPublic =
    route.path === '/' ||
    route.path === '/features' ||
    route.path === '/pricing' ||
    route.path === '/security' ||
    route.path === '/about' ||
    route.path === '/contact' ||
    route.path === '/faq' ||
    route.path === '/help' ||
    route.path === '/terms' ||
    route.path === '/privacy' ||
    route.path === '/refund-policy' ||
    route.path === '/cancellation-policy' ||
    route.path === '/tools' ||
    route.path.startsWith('/tools/') ||
    route.path === '/learn' ||
    route.path.startsWith('/learn/');

  if (isPublic) {
    let publicPage = <NotFoundPage />;
    if (route.path === '/') {
      publicPage = <HomeLandingPage />;
    } else if (route.path === '/features') {
      publicPage = <FeaturesPage />;
    } else if (route.path === '/pricing') {
      publicPage = <PricingPage />;
    } else if (route.path === '/security') {
      publicPage = <SecurityPage />;
    } else if (route.path === '/about') {
      publicPage = <AboutPage />;
    } else if (route.path === '/contact') {
      publicPage = <ContactPage />;
    } else if (route.path === '/faq') {
      publicPage = <FaqPage />;
    } else if (route.path === '/help') {
      publicPage = <HelpCenterPage />;
    } else if (route.path === '/terms') {
      publicPage = <LegalPage docKey="terms" />;
    } else if (route.path === '/privacy') {
      publicPage = <LegalPage docKey="privacy" />;
    } else if (route.path === '/refund-policy') {
      publicPage = <LegalPage docKey="refund-policy" />;
    } else if (route.path === '/cancellation-policy') {
      publicPage = <LegalPage docKey="cancellation-policy" />;
    } else if (route.path === '/tools') {
      publicPage = <PublicToolsHubPage />;
    } else if (route.path.startsWith('/tools/')) {
      publicPage = <PublicCalculatorDetailPage slug={route.path.slice('/tools/'.length) as CalcSlug} />;
    } else if (route.path === '/learn') {
      publicPage = <PublicLearnHubPage />;
    } else if (route.path.startsWith('/learn/')) {
      publicPage = <PublicArticleDetailPage slug={route.path.slice('/learn/'.length)} />;
    }

    return (
      <PublicLayout>
        {publicPage}
        <ToastViewport />
        <PaywallModal />
      </PublicLayout>
    );
  }

  if (!authBootstrapped) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-zinc-950 text-sm text-zinc-500">
        Restoring PocketFi session...
      </div>
    );
  }

  if (!state.authenticated) {
    return (
      <>
        <LoginPage />
        <ToastViewport />
      </>
    );
  }

  let page = <OverviewPage />;
  switch (route.path) {
    case '/app/overview':
      page = <OverviewPage />;
      break;
    case '/app/assets':
      page = <AssetsPage />;
      break;
    case '/app/ledger':
      page = <LedgerPage />;
      break;
    case '/app/budget':
      page = <BudgetPage />;
      break;
    case '/app/goals':
    case '/app/fire':
      page = <GoalsFirePage />;
      break;
    case '/app/arthur':
      page = <ArthurPage />;
      break;
    case '/app/import':
      page = <ImportPage />;
      break;
    case '/app/calculators':
      page = <CalculatorsPage />;
      break;
    case '/app/learning':
      page = <LearningPage />;
      break;
    case '/app/settings':
      page = <SettingsPage />;
      break;
    case '/app/feedback':
      page = <FeedbackPage />;
      break;
    case '/app/help':
      page = <HelpCenterPage />;
      break;
    case '/app/admin':
      page = <AdminPage />;
      break;
  }

  return (
    <AppShell>
      {page}
      <CommandPalette />
      <QuickAddSheet />
      <ToastViewport />
      <PaywallModal />
      <TransactionModal
        open={globalModal === 'add_tx'}
        onClose={() => {
          setGlobalModal(null);
          setSmsDraft(null);
        }}
        initial={smsDraft}
      />
      <SmsParserModal
        open={globalModal === 'sms_parser'}
        onClose={() => setGlobalModal(null)}
        onUseDraft={(draft) => {
          setSmsDraft(draft);
          setGlobalModal('add_tx');
        }}
      />
      <QuickAssetModal open={globalModal === 'add_asset'} onClose={() => setGlobalModal(null)} />
      <QuickGoalModal open={globalModal === 'add_goal'} onClose={() => setGlobalModal(null)} />
    </AppShell>
  );
}

export default function App() {
  return (
    <ClerkAppProvider>
      <PocketFiProvider>
        <PocketFiRouter />
      </PocketFiProvider>
    </ClerkAppProvider>
  );
}
