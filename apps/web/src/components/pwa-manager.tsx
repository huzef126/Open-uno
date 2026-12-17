'use client';

import { Download, RefreshCw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useActivity } from '@/lib/stores';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * Set only when the player presses "Update". The first install also fires `controllerchange`
 * (the worker claims the page), and reloading then would wipe whatever the player was doing.
 */
let updateRequested = false;

/**
 * Registers the service worker, shows an install prompt where supported, and offers app updates —
 * but never interrupts a match in progress: the update banner waits until the match ends.
 */
export function PwaManager() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissedInstall, setDismissedInstall] = useState(false);
  const inMatch = useActivity((s) => s.inMatch);

  useEffect(() => {
    if (!('serviceWorker' in navigator) || process.env.NODE_ENV !== 'production') return;
    const version = process.env.NEXT_PUBLIC_BUILD_ID ?? 'dev';
    let reg: ServiceWorkerRegistration | undefined;
    const track = (r: ServiceWorkerRegistration) => {
      if (r.waiting && navigator.serviceWorker.controller) setWaiting(r.waiting);
      r.addEventListener('updatefound', () => {
        const sw = r.installing;
        sw?.addEventListener('statechange', () => {
          if (sw.state === 'installed' && navigator.serviceWorker.controller) setWaiting(sw);
        });
      });
    };
    navigator.serviceWorker
      .register(`/sw.js?v=${encodeURIComponent(version)}`, { scope: '/' })
      .then((r) => {
        reg = r;
        track(r);
      })
      .catch((err) => console.warn('Service worker registration failed', err));
    let reloading = false;
    const onController = () => {
      if (reloading || !updateRequested) return;
      reloading = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onController);
    const poll = setInterval(() => void reg?.update().catch(() => undefined), 30 * 60_000);
    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', onController);
      clearInterval(poll);
    };
  }, []);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  if (waiting && !inMatch) {
    return (
      <div role="status" className="fixed inset-x-2 bottom-2 z-[60] mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-[var(--color-panel-strong)] p-3 shadow-2xl ring-1 ring-white/15">
        <RefreshCw className="size-5 shrink-0 text-[var(--accent)]" />
        <span className="flex-1 text-sm">A new version of Card Clash is ready.</span>
        <Button
          size="sm"
          onClick={() => {
            updateRequested = true;
            waiting.postMessage({ type: 'SKIP_WAITING' });
          }}
        >
          Update
        </Button>
      </div>
    );
  }

  if (installEvent && !dismissedInstall && !inMatch) {
    return (
      <div className="fixed inset-x-2 bottom-2 z-[60] mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-[var(--color-panel-strong)] p-3 shadow-2xl ring-1 ring-white/15">
        <Download className="size-5 shrink-0 text-[var(--accent)]" />
        <span className="flex-1 text-sm">Install Card Clash to play offline from your home screen.</span>
        <Button
          size="sm"
          onClick={async () => {
            await installEvent.prompt();
            setInstallEvent(null);
          }}
        >
          Install
        </Button>
        <button type="button" aria-label="Dismiss" className="rounded-lg p-1 text-white/70 hover:bg-white/10" onClick={() => setDismissedInstall(true)}>
          <X className="size-4" />
        </button>
      </div>
    );
  }
  return null;
}
