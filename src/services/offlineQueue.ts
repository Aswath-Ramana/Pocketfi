import { OfflineQueueItem } from '../types';
import { apiRequest } from './api/client';

const QUEUE_KEY = 'pocketfi_offline_queue_v1';

interface QueuedMutation extends OfflineQueueItem {
  path: string;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
}

function readQueue(): QueuedMutation[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeQueue(items: QueuedMutation[]): void {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
  } catch {
    // Ignore quota errors
  }
}

export function getOfflineQueueItems(): OfflineQueueItem[] {
  return readQueue().map(({ id, label, createdAt, retries }) => ({
    id,
    label,
    createdAt,
    retries,
  }));
}

export function enqueueOfflineMutation(payload: {
  label: string;
  path: string;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
}): OfflineQueueItem[] {
  const current = readQueue();
  const next: QueuedMutation[] = [
    ...current,
    {
      id: `oq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label: payload.label,
      path: payload.path,
      method: payload.method,
      body: payload.body,
      createdAt: new Date().toISOString(),
      retries: 0,
    },
  ];
  writeQueue(next);
  return getOfflineQueueItems();
}

export async function flushOfflineQueue(): Promise<{
  succeeded: number;
  remaining: OfflineQueueItem[];
}> {
  const queue = readQueue();
  if (queue.length === 0) {
    return { succeeded: 0, remaining: [] };
  }

  const remaining: QueuedMutation[] = [];
  let succeeded = 0;

  for (const item of queue) {
    try {
      await apiRequest(item.path, {
        method: item.method,
        body: item.body,
      });
      succeeded += 1;
    } catch {
      remaining.push({ ...item, retries: item.retries + 1 });
    }
  }

  writeQueue(remaining);
  return {
    succeeded,
    remaining: remaining.map(({ id, label, createdAt, retries }) => ({
      id,
      label,
      createdAt,
      retries,
    })),
  };
}

let swMessageBound = false;

/**
 * Register the PocketFi service worker and wire SYNC_OFFLINE_QUEUE messages
 * to flush any queued offline mutations.
 */
export async function registerServiceWorker(
  onFlush?: (result: { succeeded: number; remaining: OfflineQueueItem[] }) => void
): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }

  if (!swMessageBound) {
    swMessageBound = true;
    navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
      if (event.data && event.data.type === 'SYNC_OFFLINE_QUEUE') {
        void flushOfflineQueue().then((res) => {
          onFlush?.(res);
        });
      }
    });
    window.addEventListener('online', () => {
      void flushOfflineQueue().then((res) => {
        onFlush?.(res);
      });
    });
  }

  try {
    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    return registration;
  } catch {
    return null;
  }
}
