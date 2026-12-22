import { getSupabaseAccessToken } from './supabase';

const APP_NOTIFICATION_ICON = '/pwa-192x192.png';

export type SystemNotificationPermission = NotificationPermission | 'unsupported';

export interface PushSyncResult {
  ok: boolean;
  error?: string;
  isApple?: boolean;
  endpointHost?: string;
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
  const isIpadOs = /macintosh/i.test(ua) && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1;
  return isClassicIos || isIpadOs;
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone)
  );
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

let swRegisterPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export async function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  if (!swRegisterPromise) {
    swRegisterPromise = (async () => {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        await reg.update().catch(() => {});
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

export async function syncWebPushSubscription(): Promise<PushSyncResult> {
  if (!isSystemNotificationSupported()) {
    return { ok: false, error: 'Notifications are not supported in this browser.' };
  }
  if (isIosBrowser() && !isStandalonePwa()) {
    return {
      ok: false,
      error: 'On iOS, add this app to your Home Screen first, then open it from the Home Screen icon.',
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
    const { publicKey } = (await keyRes.json().catch(() => ({}))) as { publicKey?: string };
    if (!publicKey) {
      return { ok: false, error: 'Server VAPID public key is missing.' };
    }

    const serverKeyBytes = urlBase64ToUint8Array(publicKey);
    let sub = await reg.pushManager.getSubscription();

    // If an older subscription uses a different VAPID key, APNs/WebKit silently drops pushes.
    if (sub && sub.options?.applicationServerKey && !keysEqual(sub.options.applicationServerKey, serverKeyBytes)) {
      await sub.unsubscribe().catch(() => {});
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

    return { ok: true, isApple, endpointHost };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to register background push on this device.',
    };
  }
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
    const result = await Notification.requestPermission();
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
    ...(payload.tag ? { tag: payload.tag } : {}),
  };

  try {
    const reg = await registerNotificationServiceWorker();
    if (reg && typeof reg.showNotification === 'function') {
      await reg.showNotification(payload.title, options);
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
