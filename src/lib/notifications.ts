import { getSupabaseAccessToken } from './supabase';

const APP_NOTIFICATION_ICON = '/assets/aistudio/IMG_20261215_174632_317_87b882da.jpg';

export type SystemNotificationPermission = NotificationPermission | 'unsupported';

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
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

function urlBase64ToUint8Array(base64String: string): ArrayBuffer {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray.buffer;
}

let swRegisterPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export async function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  if (!swRegisterPromise) {
    swRegisterPromise = (async () => {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<void>((resolve) => window.setTimeout(resolve, 2000)),
        ]);
        return reg;
      } catch {
        swRegisterPromise = null;
        return null;
      }
    })();
  }
  return swRegisterPromise;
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

export async function syncWebPushSubscription(): Promise<boolean> {
  if (!isWebPushSupported() || Notification.permission !== 'granted') {
    return false;
  }

  try {
    const reg = await registerNotificationServiceWorker();
    if (!reg || !reg.pushManager) return false;

    const keyRes = await fetch('/api/push/public-key', { credentials: 'include' });
    if (!keyRes.ok) return false;
    const { publicKey } = (await keyRes.json().catch(() => ({}))) as { publicKey?: string };
    if (!publicKey) return false;

    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }

    const headers = await buildPushAuthHeaders();
    const saveRes = await fetch('/api/push/subscribe', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ subscription: sub.toJSON() }),
    });
    return saveRes.ok;
  } catch {
    return false;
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
    const result = await Notification.requestPermission();
    if (result === 'granted') {
      await registerNotificationServiceWorker();
      await syncWebPushSubscription();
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

  const options: NotificationOptions & { renotify?: boolean; vibrate?: number[] } = {
    body: payload.body || '',
    icon: APP_NOTIFICATION_ICON,
    badge: APP_NOTIFICATION_ICON,
    tag: payload.tag || 'our-little-universe',
    renotify: Boolean(payload.tag),
    vibrate: [120, 60, 120],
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
