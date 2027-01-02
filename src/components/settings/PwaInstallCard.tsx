import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Smartphone } from 'lucide-react';
import { Button, Card } from '../ui';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function PwaInstallCard({
  pushToast,
}: {
  pushToast: (title: string, detail?: string, tone?: 'success' | 'error' | 'neutral') => void;
}) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((window.navigator as unknown as { standalone?: boolean }).standalone);
    setIsInstalled(standalone);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      pushToast('PocketFi installed', 'You can now launch PocketFi from your home screen.', 'success');
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [pushToast]);

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
    }
  };

  return (
    <Card className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <Smartphone className="h-4 w-4 text-emerald-600" />
          Install PocketFi App
        </h3>
        {isInstalled ? (
          <p className="text-xs text-emerald-600 flex items-center gap-1">
            <CheckCircle2 className="h-3.5 w-3.5" />
            App Installed on this device.
          </p>
        ) : deferredPrompt ? (
          <p className="text-xs text-zinc-500">
            Install PocketFi on your home screen or desktop for instant launch and offline read support.
          </p>
        ) : (
          <p className="text-xs text-zinc-500">
            On iOS Safari: tap <strong>Share → Add to Home Screen</strong>. On Chrome/Edge: use the browser menu → <strong>Install app</strong>.
          </p>
        )}
      </div>

      {isInstalled ? (
        <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300 text-xs font-medium self-start sm:self-center">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Installed
        </span>
      ) : deferredPrompt ? (
        <Button size="sm" onClick={handleInstall}>
          <Download className="h-3.5 w-3.5" />
          Install App
        </Button>
      ) : null}
    </Card>
  );
}
