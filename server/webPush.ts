import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as webpushMod from 'web-push';
import { db } from './db.ts';

const webpush = ((webpushMod as unknown as { default?: typeof webpushMod }).default ??
  webpushMod) as typeof webpushMod;

const VAPID_FILE = path.resolve(process.cwd(), 'data', 'vapid.json');

interface VapidKeys {
  publicKey: string;
  privateKey: string;
  subject: string;
}

function loadOrCreateVapidKeys(): VapidKeys {
  const envPublic = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPrivate = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (process.env.VAPID_SUBJECT || 'mailto:alerts@ourlittleuniverse.app').trim();

  if (envPublic && envPrivate) {
    return { publicKey: envPublic, privateKey: envPrivate, subject };
  }

  try {
    if (fs.existsSync(VAPID_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8')) as Partial<VapidKeys>;
      if (parsed.publicKey && parsed.privateKey) {
        return {
          publicKey: parsed.publicKey,
          privateKey: parsed.privateKey,
          subject: parsed.subject || subject,
        };
      }
    }
  } catch {
    // Regenerate if corrupt
  }

  const generated = webpush.generateVAPIDKeys();
  const keys: VapidKeys = {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    subject,
  };
  try {
    fs.mkdirSync(path.dirname(VAPID_FILE), { recursive: true });
    fs.writeFileSync(VAPID_FILE, JSON.stringify(keys, null, 2), { mode: 0o600 });
  } catch {
    // Ignore disk write failure in read-only env
  }
  return keys;
}

const vapidKeys = loadOrCreateVapidKeys();
webpush.setVapidDetails(vapidKeys.subject, vapidKeys.publicKey, vapidKeys.privateKey);

export function getVapidPublicKey(): string {
  return vapidKeys.publicKey;
}

export function getVapidKeyFingerprint(): string {
  return crypto.createHash('sha256').update(vapidKeys.publicKey).digest('hex').slice(0, 12);
}

export function savePushSubscription(params: {
  userId: string;
  coupleId?: string | null;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string;
}): void {
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO push_subscriptions (id, user_id, couple_id, endpoint, p256dh, auth, user_agent, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
     ON CONFLICT(endpoint) DO UPDATE SET
       user_id = excluded.user_id,
       couple_id = excluded.couple_id,
       p256dh = excluded.p256dh,
       auth = excluded.auth,
       user_agent = excluded.user_agent,
       updated_at = datetime('now')`
  ).run(id, params.userId, params.coupleId || null, params.endpoint, params.p256dh, params.auth, params.userAgent || '');
}

export function removePushSubscription(userId: string, endpoint?: string): void {
  if (endpoint) {
    db.prepare(`DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?`).run(userId, endpoint);
    return;
  }
  db.prepare(`DELETE FROM push_subscriptions WHERE user_id = ?`).run(userId);
}

export function removeAllPushSubscriptionsForUser(userId: string): void {
  db.prepare(`DELETE FROM push_subscriptions WHERE user_id = ?`).run(userId);
}

export interface PushDeliveryError {
  statusCode?: number;
  message: string;
  isApple: boolean;
}

export interface PushSendResult {
  sent: number;
  failed: number;
  appleCount: number;
  errors: PushDeliveryError[];
}

export function isApplePushEndpoint(endpoint: string): boolean {
  try {
    const host = new URL(endpoint).hostname.toLowerCase();
    return host.endsWith('.push.apple.com') || host === 'web.push.apple.com';
  } catch {
    return false;
  }
}

export function getPushSubscriptionStats(userId: string): {
  subscriptionCount: number;
  appleCount: number;
  vapidConfigured: boolean;
} {
  const rows = db
    .prepare(`SELECT endpoint FROM push_subscriptions WHERE user_id = ?`)
    .all(userId) as Array<{ endpoint: string }>;
  const appleCount = rows.filter((r) => isApplePushEndpoint(r.endpoint)).length;
  return {
    subscriptionCount: rows.length,
    appleCount,
    vapidConfigured: Boolean(vapidKeys.publicKey && vapidKeys.privateKey),
  };
}

function shouldPruneSubscription(statusCode: number | undefined, message: string): boolean {
  if (statusCode === 404 || statusCode === 410) return true;
  if (statusCode === 403 && /VapidPkHashMismatch|BadJwtToken/i.test(message)) return true;
  if (statusCode === 400 && /BadWebPushToken|Unregistered|BadDeviceToken/i.test(message)) return true;
  return false;
}

export async function sendPushToUser(
  userId: string,
  payload: { title: string; body?: string; tag?: string; url?: string }
): Promise<PushSendResult> {
  const rows = db
    .prepare(`SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?`)
    .all(userId) as Array<{ id: string; endpoint: string; p256dh: string; auth: string }>;

  if (rows.length === 0) {
    return { sent: 0, failed: 0, appleCount: 0, errors: [] };
  }

  // Keep payload compact and avoid static colliding tags on repeat alerts.
  const isRepeatOnline = payload.tag === 'olu-partner-online';
  const bodyJson = JSON.stringify({
    title: payload.title,
    body: payload.body || '',
    url: payload.url || '/',
    ...(payload.tag && !isRepeatOnline ? { tag: payload.tag } : {}),
  });

  const rawTopic = !isRepeatOnline
    ? (payload.tag || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32)
    : '';

  let sent = 0;
  let failed = 0;
  let appleCount = 0;
  const errors: PushDeliveryError[] = [];

  await Promise.all(
    rows.map(async (sub) => {
      const isApple = isApplePushEndpoint(sub.endpoint);
      if (isApple) appleCount += 1;
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          bodyJson,
          {
            TTL: 86400,
            urgency: 'high',
            // Omit Topic on Apple APNs to avoid silent coalescing or strict header rejections.
            ...(!isApple && rawTopic ? { topic: rawTopic } : {}),
          }
        );
        sent += 1;
      } catch (err) {
        failed += 1;
        const typedErr = err as { statusCode?: number; body?: string; message?: string };
        const statusCode = typedErr?.statusCode;
        const message = (typedErr?.body || typedErr?.message || 'Push send failed').toString().slice(0, 180);
        errors.push({ statusCode, message, isApple });
        if (shouldPruneSubscription(statusCode, message)) {
          db.prepare(`DELETE FROM push_subscriptions WHERE id = ?`).run(sub.id);
        }
      }
    })
  );

  return { sent, failed, appleCount, errors };
}
