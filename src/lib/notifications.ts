import { getSupabaseAccessToken } from './supabase';

const APP_NOTIFICATION_ICON = '/pwa-192x192.png';
const VAPID_FP_STORAGE_KEY = 'olu_vapid_fp';

export type SystemNotificationPermission = NotificationPermission | 'unsupported';

export interface PushSyncResult {
  ok: boolean;
  error?: string;
  isApple?: boolean;
  endpointHost?: string;
}

export interface SyncPushOptions {
  forceResubscribe?: boolean;
}

export function isSystemNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function isWebPushSupported(): boolean {
  return (
    isSystemNotificationSupported() &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function getNotificationPermission(): SystemNotificationPermission {
  if (!isSystemNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export function isIosBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isClassicIos = /iphone|ipad|ipod/i.test(ua);
  const isIpadOs =
    /macintosh/i.test(ua) &&
    typeof navigator.maxTouchPoints === 'number' &&
    navigator.maxTouchPoints > 1;
  return isClassicIos || isIpadOs;
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

export function isRunningInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function keysEqual(a: ArrayBuffer | null, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.byteLength) return false;
  const view = new Uint8Array(a);
  for (let i = 0; i < view.length; i += 1) {
    if (view[i] !== b[i]) return false;
  }
  return true;
}

function getEndpointHost(endpoint: string): string {
  try {
    return new URL(endpoint).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function readStoredVapidFp(): string | null {
  try {
    return localStorage.getItem(VAPID_FP_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredVapidFp(fp: string | null): void {
  try {
    if (fp) {
      localStorage.setItem(VAPID_FP_STORAGE_KEY, fp);
    } else {
      localStorage.removeItem(VAPID_FP_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

let swRegisterPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export async function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  if (!swRegisterPromise) {
    swRegisterPromise = (async () => {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js', {
          scope: '/',
          updateViaCache: 'none',
        });
        const readyReg = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<ServiceWorkerRegistration>((resolve) => window.setTimeout(() => resolve(reg), 4000)),
        ]);
        return readyReg || reg;
      } catch {
        swRegisterPromise = null;
        return null;
      }
    })();
  }
  return swRegisterPromise;
}

async function waitForActiveWorker(reg: ServiceWorkerRegistration): Promise<ServiceWorkerRegistration> {
  if (reg.active) return reg;
  const worker = reg.installing || reg.waiting;
  if (!worker) return reg;
  await new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, 4000);
    const onStateChange = () => {
      if (worker.state === 'activated' || worker.state === 'redundant') {
        worker.removeEventListener('statechange', onStateChange);
        window.clearTimeout(timer);
        resolve();
      }
    };
    worker.addEventListener('statechange', onStateChange);
  });
  return reg;
}

async function buildPushAuthHeaders(): Promise<HeadersInit> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  const token = await getSupabaseAccessToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

let syncInFlight: Promise<PushSyncResult> | null = null;

async function performSyncWebPush(options: SyncPushOptions = {}): Promise<PushSyncResult> {
  if (!isSystemNotificationSupported()) {
    return { ok: false, error: 'Notifications are not supported in this browser.' };
  }
  if (isIosBrowser() && !isStandalonePwa()) {
    return {
      ok: false,
      error: 'On iOS, add this app to your Home Screen from Safari first, then open the Home Screen icon.',
    };
  }
  if (isRunningInIframe()) {
    return {
      ok: false,
      error: 'Open the app directly in its own browser window (or Home Screen icon) to enable push alerts.',
    };
  }
  if (!isWebPushSupported()) {
    return { ok: false, error: 'Web Push is unavailable on this browser/device.' };
  }
  if (Notification.permission !== 'granted') {
    return { ok: false, error: 'Notification permission has not been granted yet.' };
  }

  try {
    const initialReg = await registerNotificationServiceWorker();
    if (!initialReg) {
      return { ok: false, error: 'Service worker failed to register.' };
    }
    const reg = await waitForActiveWorker(initialReg);
    if (!reg.pushManager) {
      return { ok: false, error: 'PushManager is unavailable on this device.' };
    }

    const keyRes = await fetch('/api/push/public-key', { credentials: 'include', cache: 'no-store' });
    if (!keyRes.ok) {
      return { ok: false, error: `Failed to fetch push key (${keyRes.status}).` };
    }
    const { publicKey, fingerprint } = (await keyRes.json().catch(() => ({}))) as {
      publicKey?: string;
      fingerprint?: string;
    };
    if (!publicKey) {
      return { ok: false, error: 'Server VAPID public key is missing.' };
    }

    const serverKeyBytes = urlBase64ToUint8Array(publicKey);
    const storedFp = readStoredVapidFp();
    const fpChanged = Boolean(fingerprint && storedFp && storedFp !== fingerprint);
    let sub = await reg.pushManager.getSubscription();

    const keyMismatch =
      Boolean(sub?.options?.applicationServerKey) &&
      !keysEqual(sub!.options!.applicationServerKey!, serverKeyBytes);

    // Unsubscribe and re-create when forced, on VAPID key mismatch, or when server key fingerprint rotated.
    // (Important for iOS WebKit where sub.options.applicationServerKey can be omitted.)
    if (sub && (options.forceResubscribe || keyMismatch || fpChanged)) {
      const oldEndpoint = sub.endpoint;
      await sub.unsubscribe().catch(() => {});
      const headers = await buildPushAuthHeaders();
      await fetch('/api/push/unsubscribe', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ endpoint: oldEndpoint }),
      }).catch(() => {});
      sub = null;
    }

    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: serverKeyBytes as unknown as BufferSource,
      });
    }

    const endpointHost = getEndpointHost(sub.endpoint);
    const isApple = endpointHost.endsWith('.push.apple.com') || endpointHost === 'web.push.apple.com';

    const headers = await buildPushAuthHeaders();
    const saveRes = await fetch('/api/push/subscribe', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ subscription: sub.toJSON() }),
    });
    if (!saveRes.ok) {
      const errData = (await saveRes.json().catch(() => ({}))) as { error?: string };
      return {
        ok: false,
        error: errData.error || `Could not save push subscription (${saveRes.status}).`,
        isApple,
        endpointHost,
      };
    }

    if (fingerprint) writeStoredVapidFp(fingerprint);
    return { ok: true, isApple, endpointHost };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to register background push on this device.',
    };
  }
}

export async function syncWebPushSubscription(options: SyncPushOptions = {}): Promise<PushSyncResult> {
  if (syncInFlight) {
    const prev = await syncInFlight;
    if (!options.forceResubscribe) return prev;
  }
  const run = performSyncWebPush(options).finally(() => {
    if (syncInFlight === run) syncInFlight = null;
  });
  syncInFlight = run;
  return run;
}

export async function unsubscribeWebPush(): Promise<void> {
  if (!isWebPushSupported()) return;
  try {
    const reg = await registerNotificationServiceWorker();
    const sub = await reg?.pushManager?.getSubscription();
    const endpoint = sub?.endpoint;
    if (sub) {
      await sub.unsubscribe().catch(() => {});
    }
    writeStoredVapidFp(null);
    const headers = await buildPushAuthHeaders();
    await fetch('/api/push/unsubscribe', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ endpoint }),
    }).catch(() => {});
  } catch {
    // ignore
  }
}

export async function requestSystemNotificationPermission(): Promise<SystemNotificationPermission> {
  if (!isSystemNotificationSupported()) return 'unsupported';
  try {
    // IMPORTANT for iOS Safari/PWA: invoke requestPermission() synchronously inside the tap gesture
    // before awaiting any async network/service-worker calls.
    const permPromise = new Promise<NotificationPermission>((resolve) => {
      const maybePromise = Notification.requestPermission(resolve);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(resolve).catch(() => resolve(Notification.permission));
      }
    });
    const result = await permPromise;
    if (result === 'granted') {
      await registerNotificationServiceWorker();
    }
    return result;
  } catch {
    return Notification.permission;
  }
}

export async function showSystemNotification(payload: {
  title: string;
  body?: string;
  tag?: string;
}): Promise<boolean> {
  if (!isSystemNotificationSupported() || Notification.permission !== 'granted') {
    return false;
  }

  const options: NotificationOptions = {
    body: payload.body || '',
    icon: APP_NOTIFICATION_ICON,
    badge: APP_NOTIFICATION_ICON,
    ...(payload.tag && payload.tag !== 'olu-partner-online' ? { tag: payload.tag } : {}),
  };

  try {
    const reg = await registerNotificationServiceWorker();
    if (reg && typeof reg.showNotification === 'function') {
      await reg.showNotification(payload.title, options).catch(() =>
        reg.showNotification(payload.title, { body: payload.body || '' })
      );
      return true;
    }
  } catch {
    // Fall back to Window Notification constructor on desktop browsers
  }

  try {
    const notif = new Notification(payload.title, options);
    notif.onclick = () => {
      window.focus();
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}
