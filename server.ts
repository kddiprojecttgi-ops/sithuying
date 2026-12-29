import './server/env.ts';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { WebSocket, WebSocketServer } from 'ws';
import { db, initDatabase, UPLOADS_DIR } from './server/db.ts';
import {
  clearSessionCookie,
  generateInviteCode,
  hashSecret,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  signSessionToken,
  verifySecret,
  verifySessionToken,
} from './server/security.ts';
import {
  isSupabaseAdminConfigured,
  supabaseAdmin,
  verifySupabaseBearerWithRls,
  verifySupabaseCaller,
} from './server/supabaseAdmin.ts';
import {
  getPushSubscriptionStats,
  getVapidKeyFingerprint,
  getVapidPublicKey,
  removeAllPushSubscriptionsForUser,
  removePushSubscription,
  savePushSubscription,
  sendPushToUser,
} from './server/webPush.ts';

initDatabase();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self)');
  next();
});
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
app.use(express.json({ limit: '1mb' }));

interface AuthedRequest extends Request {
  userId?: string;
  coupleId?: string | null;
}

const ALLOWED_IMAGE_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_IMAGE_MIME[file.mimetype]) {
      cb(new Error('Only JPEG, PNG, WebP, and GIF images are allowed.'));
      return;
    }
    cb(null, true);
  },
});

// Active WebSocket connections mapped by coupleId -> Map<userId, Set<WebSocket>>
const wsClientsByCouple = new Map<string, Map<string, Set<WebSocket>>>();
const wsUserMap = new WeakMap<
  WebSocket,
  { userId: string; coupleId: string | null; isActive: boolean; lastHeartbeatAt: number }
>();
const lastOnlinePushAt = new Map<string, number>();
const activePresenceState = new Map<string, { coupleId: string; lastActiveAt: number }>();
const PRESENCE_STALE_MS = 45_000;

function hasActiveVisibleSocket(coupleId: string, userId: string, nowMs = Date.now()): boolean {
  const coupleMap = wsClientsByCouple.get(coupleId);
  const userSet = coupleMap?.get(userId);
  if (userSet) {
    for (const sock of userSet) {
      if (sock.readyState !== WebSocket.OPEN) continue;
      const meta = wsUserMap.get(sock);
      if (meta && meta.isActive && nowMs - meta.lastHeartbeatAt <= PRESENCE_STALE_MS) {
        return true;
      }
    }
  }
  const restState = activePresenceState.get(userId);
  if (restState && restState.coupleId === coupleId && nowMs - restState.lastActiveAt <= PRESENCE_STALE_MS) {
    return true;
  }
  return false;
}

function getActiveOnlineCount(coupleId: string, nowMs = Date.now()): number {
  const coupleMap = wsClientsByCouple.get(coupleId);
  const ids = new Set<string>();
  if (coupleMap) {
    for (const uid of coupleMap.keys()) {
      if (hasActiveVisibleSocket(coupleId, uid, nowMs)) ids.add(uid);
    }
  }
  for (const [uid, st] of activePresenceState.entries()) {
    if (st.coupleId === coupleId && nowMs - st.lastActiveAt <= PRESENCE_STALE_MS) {
      ids.add(uid);
    }
  }
  return ids.size;
}

function setUserActivePresence(userId: string, coupleId: string, active: boolean, page?: string): void {
  const nowMs = Date.now();
  const wasOnline = hasActiveVisibleSocket(coupleId, userId, nowMs);

  if (active) {
    activePresenceState.set(userId, { coupleId, lastActiveAt: nowMs });
  } else {
    activePresenceState.delete(userId);
  }

  const isNowOnline = hasActiveVisibleSocket(coupleId, userId, nowMs);

  db.prepare(
    `INSERT INTO user_presence (user_id, couple_id, is_online, current_page, last_seen_at, updated_at)
     VALUES (?, ?, ?, COALESCE(?, 'dashboard'), datetime('now'), datetime('now'))
     ON CONFLICT(user_id) DO UPDATE SET
       couple_id = excluded.couple_id,
       is_online = excluded.is_online,
       current_page = COALESCE(?, user_presence.current_page),
       last_seen_at = datetime('now'),
       updated_at = datetime('now')`
  ).run(userId, coupleId, isNowOnline ? 1 : 0, page ?? null, page ?? null);

  if (wasOnline !== isNowOnline) {
    broadcastToCouple(coupleId, 'sync:presence', {
      userId,
      isOnline: isNowOnline,
      onlineTogether: getActiveOnlineCount(coupleId, nowMs) >= 2,
    });
  }

  if (!wasOnline && isNowOnline) {
    const lastPush = lastOnlinePushAt.get(userId) || 0;
    if (nowMs - lastPush > 45_000) {
      lastOnlinePushAt.set(userId, nowMs);
      const partner = db
        .prepare(`SELECT user_id FROM couple_members WHERE couple_id = ? AND user_id != ? AND status = 'active' LIMIT 1`)
        .get(coupleId, userId) as { user_id: string } | undefined;
      if (partner) {
        const sender = db.prepare(`SELECT display_name, nickname FROM profiles WHERE id = ?`).get(userId) as
          | { display_name: string; nickname: string | null }
          | undefined;
        const senderLabel = sender?.nickname || sender?.display_name || 'Your partner';
        void sendPushToUser(partner.user_id, {
          title: `${senderLabel} is online right now`,
          body: 'Tap to open Our Little Universe together.',
          tag: 'olu-partner-online',
        });
      }
    }
  }
}

function getActiveCoupleIdForUser(userId: string): string | null {
  const row = db
    .prepare(`SELECT couple_id FROM couple_members WHERE user_id = ? AND status = 'active' LIMIT 1`)
    .get(userId) as { couple_id: string } | undefined;
  return row ? row.couple_id : null;
}

function broadcastToCouple(coupleId: string, event: string, payload: unknown, excludeUserId?: string): void {
  const coupleSockets = wsClientsByCouple.get(coupleId);
  if (!coupleSockets) return;
  const serialized = JSON.stringify({ event, payload });
  for (const [uid, sockets] of coupleSockets.entries()) {
    if (excludeUserId && uid === excludeUserId) continue;
    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(serialized);
      }
    }
  }
}

function buildSessionPayload(userId: string) {
  const user = db
    .prepare(
      `SELECT id, email, display_name, nickname, avatar_url, birthday, bio, created_at
       FROM profiles WHERE id = ?`
    )
    .get(userId) as Record<string, unknown> | undefined;

  if (!user) return null;

  const settings = db
    .prepare(`SELECT user_id, theme_preset, dark_mode, notifications_enabled, sound_enabled FROM user_settings WHERE user_id = ?`)
    .get(userId) as Record<string, unknown> | undefined;

  const coupleId = getActiveCoupleIdForUser(userId);
  let couple: Record<string, unknown> | null = null;
  let members: Array<Record<string, unknown>> = [];

  if (coupleId) {
    couple =
      (db
        .prepare(
          `SELECT id, name, together_since, anniversary_date, theme_preset, emblem_url, created_by, created_at
           FROM couples WHERE id = ?`
        )
        .get(coupleId) as Record<string, unknown> | undefined) ?? null;

    const rawMembers = db
      .prepare(
        `SELECT cm.id, cm.couple_id, cm.user_id, cm.role, cm.nickname, cm.status, cm.joined_at,
                p.email, p.display_name, p.nickname AS profile_nickname, p.avatar_url, p.birthday, p.bio, p.created_at AS profile_created_at
         FROM couple_members cm
         JOIN profiles p ON p.id = cm.user_id
         WHERE cm.couple_id = ? AND cm.status = 'active'
         ORDER BY cm.joined_at ASC`
      )
      .all(coupleId) as Array<Record<string, unknown>>;

    members = rawMembers.map((m) => ({
      id: m.id,
      couple_id: m.couple_id,
      user_id: m.user_id,
      role: m.role,
      nickname: m.nickname,
      status: m.status,
      joined_at: m.joined_at,
      profile: {
        id: m.user_id,
        email: m.email,
        display_name: m.display_name,
        nickname: m.profile_nickname,
        avatar_url: m.avatar_url,
        birthday: m.birthday,
        bio: m.bio,
        created_at: m.profile_created_at,
      },
    }));
  }

  return {
    backendMode: isSupabaseAdminConfigured ? 'supabase' : 'local-server',
    user,
    couple,
    members,
    settings: settings
      ? {
          ...settings,
          dark_mode: Boolean(settings.dark_mode),
          notifications_enabled: Boolean(settings.notifications_enabled),
          sound_enabled: Boolean(settings.sound_enabled),
        }
      : {
          user_id: userId,
          theme_preset: 'blush-cream',
          dark_mode: false,
          notifications_enabled: true,
          sound_enabled: true,
        },
  };
}

function requireCsrfHeader(req: Request, res: Response, next: NextFunction): void {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const requestedWith = req.headers['x-requested-with'];
    if (requestedWith !== 'XMLHttpRequest') {
      res.status(403).json({ error: 'Invalid request origin header.' });
      return;
    }
  }
  next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const cookies = parseCookieHeader(req.headers.cookie);
  const token = cookies[SESSION_COOKIE_NAME];
  const userId = verifySessionToken(token);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const exists = db.prepare(`SELECT id FROM profiles WHERE id = ?`).get(userId);
  if (!exists) {
    res.status(401).json({ error: 'Session account no longer exists.' });
    return;
  }
  req.userId = userId;
  req.coupleId = getActiveCoupleIdForUser(userId);
  next();
}

function requireCouple(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.userId || !req.coupleId) {
    res.status(403).json({ error: 'Please create or join a couple space first.' });
    return;
  }
  next();
}

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function mapWeatherCode(code: number): string {
  if (code === 0) return 'Clear skies';
  if (code <= 3) return 'Partly cloudy';
  if (code <= 48) return 'Soft mist';
  if (code <= 67) return 'Gentle rain';
  if (code <= 77) return 'Snowfall';
  if (code <= 82) return 'Rain showers';
  if (code <= 99) return 'Thunderstorm';
  return 'Calm skies';
}

function getPublicClientConfig(): { supabaseUrl: string; supabaseAnonKey: string } {
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  const supabaseAnonKey = (process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  return { supabaseUrl, supabaseAnonKey };
}

// ============================================================================
// HEALTH & WEATHER ROUTES
// ============================================================================
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    supabaseAdminConfigured: isSupabaseAdminConfigured,
    backendMode: isSupabaseAdminConfigured ? 'supabase' : 'local-server',
  });
});

app.get('/api/public-config', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(getPublicClientConfig());
});

app.get('/api/weather', async (req, res) => {
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    res.status(400).json({ error: 'Valid latitude and longitude are required.' });
    return;
  }

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat.toFixed(4))}&longitude=${encodeURIComponent(lon.toFixed(4))}&current=temperature_2m,weather_code`;
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) {
      res.status(502).json({ error: 'Weather service unavailable.' });
      return;
    }
    const data = (await response.json()) as {
      current?: { temperature_2m?: number; weather_code?: number };
    };
    const temp = data.current?.temperature_2m;
    const code = data.current?.weather_code ?? 0;
    if (typeof temp !== 'number') {
      res.status(502).json({ error: 'Weather data incomplete.' });
      return;
    }
    res.json({
      temperatureC: Math.round(temp),
      condition: mapWeatherCode(code),
      locationLabel: 'Your Sky',
      code,
    });
  } catch {
    res.status(502).json({ error: 'Unable to fetch weather right now.' });
  }
});

// ============================================================================
// AUTHENTICATION & ACCOUNT RECOVERY
// ============================================================================
app.get('/api/auth/session', (req: AuthedRequest, res) => {
  const cookies = parseCookieHeader(req.headers.cookie);
  const userId = verifySessionToken(cookies[SESSION_COOKIE_NAME]);
  if (!userId) {
    res.json({
      backendMode: isSupabaseAdminConfigured ? 'supabase' : 'local-server',
      user: null,
      couple: null,
      members: [],
      settings: null,
    });
    return;
  }
  const bundle = buildSessionPayload(userId);
  if (!bundle) {
    clearSessionCookie(req, res);
    res.json({ backendMode: 'local-server', user: null, couple: null, members: [], settings: null });
    return;
  }
  res.json(bundle);
});

app.post('/api/auth/register', requireCsrfHeader, (req, res) => {
  const email = sanitizeText(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const displayName = sanitizeText(req.body?.displayName, 80);
  const birthday = sanitizeText(req.body?.birthday, 20) || null;
  const recoveryPhrase = sanitizeText(req.body?.recoveryPhrase, 120);

  if (!email || !email.includes('@') || !email.includes('.')) {
    res.status(400).json({ error: 'Please provide a valid email address.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }
  if (!displayName) {
    res.status(400).json({ error: 'Please enter your name.' });
    return;
  }
  if (recoveryPhrase.length < 6) {
    res.status(400).json({ error: 'Please enter a personal recovery phrase (at least 6 characters).' });
    return;
  }

  const existing = db.prepare(`SELECT id FROM profiles WHERE email = ?`).get(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const userId = crypto.randomUUID();
  const passwordHash = hashSecret(password);
  const recoveryHash = hashSecret(recoveryPhrase.toLowerCase());
  const defaultAvatars = [
    '/src/assets/images/avatar_partner_luna_1797115213075.jpg',
    '/src/assets/images/avatar_partner_sol_1797115213817.jpg',
  ];
  const avatarUrl = defaultAvatars[Math.floor(Math.random() * defaultAvatars.length)];

  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO profiles (id, email, password_hash, recovery_key_hash, display_name, avatar_url, birthday)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(userId, email, passwordHash, recoveryHash, displayName, avatarUrl, birthday);

    db.prepare(
      `INSERT INTO user_settings (user_id, theme_preset, dark_mode, notifications_enabled, sound_enabled)
       VALUES (?, 'blush-cream', 0, 1, 1)`
    ).run(userId);

    db.prepare(
      `INSERT INTO user_presence (user_id, couple_id, is_online, current_page)
       VALUES (?, NULL, 1, 'create-space')`
    ).run(userId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: 'Could not create account.' });
    return;
  }

  const token = signSessionToken(userId);
  setSessionCookie(req, res, token);
  res.status(201).json(buildSessionPayload(userId));
});

app.post('/api/auth/login', requireCsrfHeader, (req, res) => {
  const email = sanitizeText(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const account = db
    .prepare(`SELECT id, password_hash FROM profiles WHERE email = ?`)
    .get(email) as { id: string; password_hash: string } | undefined;

  if (!account || !verifySecret(password, account.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const token = signSessionToken(account.id);
  setSessionCookie(req, res, token);
  res.json(buildSessionPayload(account.id));
});

app.post('/api/auth/logout', requireCsrfHeader, (req: AuthedRequest, res) => {
  const cookies = parseCookieHeader(req.headers.cookie);
  const userId = verifySessionToken(cookies[SESSION_COOKIE_NAME]);
  if (userId) {
    const coupleId = getActiveCoupleIdForUser(userId);
    activePresenceState.delete(userId);
    if (coupleId) {
      const coupleMap = wsClientsByCouple.get(coupleId);
      const userSet = coupleMap?.get(userId);
      if (userSet) {
        for (const sock of userSet) {
          const meta = wsUserMap.get(sock);
          if (meta) meta.isActive = false;
        }
      }
      db.prepare(`UPDATE user_presence SET is_online = 0, last_seen_at = datetime('now'), updated_at = datetime('now') WHERE user_id = ?`).run(userId);
      broadcastToCouple(coupleId, 'sync:presence', { userId, isOnline: false, onlineTogether: false });
    } else {
      db.prepare(`UPDATE user_presence SET is_online = 0, last_seen_at = datetime('now'), updated_at = datetime('now') WHERE user_id = ?`).run(userId);
    }
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.post('/api/auth/recover', requireCsrfHeader, (req, res) => {
  const email = sanitizeText(req.body?.email, 160).toLowerCase();
  const recoveryPhrase = sanitizeText(req.body?.recoveryPhrase, 120).toLowerCase();
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (!email || !recoveryPhrase || newPassword.length < 8) {
    res.status(400).json({ error: 'Provide your email, recovery phrase, and a new password (8+ characters).' });
    return;
  }

  const account = db
    .prepare(`SELECT id, recovery_key_hash FROM profiles WHERE email = ?`)
    .get(email) as { id: string; recovery_key_hash: string } | undefined;

  if (!account || !verifySecret(recoveryPhrase, account.recovery_key_hash)) {
    res.status(401).json({ error: 'Email or personal recovery phrase did not match.' });
    return;
  }

  const nextHash = hashSecret(newPassword);
  db.prepare(`UPDATE profiles SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
    nextHash,
    account.id
  );

  res.json({ ok: true, message: 'Password updated. You may now sign in.' });
});

app.post('/api/auth/change-password', requireCsrfHeader, requireAuth, (req: AuthedRequest, res) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (newPassword.length < 8) {
    res.status(400).json({ error: 'New password must be at least 8 characters.' });
    return;
  }
  const account = db
    .prepare(`SELECT password_hash FROM profiles WHERE id = ?`)
    .get(req.userId!) as { password_hash: string };

  if (!verifySecret(currentPassword, account.password_hash)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }
  db.prepare(`UPDATE profiles SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
    hashSecret(newPassword),
    req.userId!
  );
  res.json({ ok: true });
});

app.post('/api/auth/recovery-phrase', requireCsrfHeader, requireAuth, (req: AuthedRequest, res) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPhrase = sanitizeText(req.body?.recoveryPhrase, 120).toLowerCase();
  if (newPhrase.length < 6) {
    res.status(400).json({ error: 'Recovery phrase must be at least 6 characters.' });
    return;
  }
  const account = db
    .prepare(`SELECT password_hash FROM profiles WHERE id = ?`)
    .get(req.userId!) as { password_hash: string };
  if (!verifySecret(currentPassword, account.password_hash)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }
  db.prepare(`UPDATE profiles SET recovery_key_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
    hashSecret(newPhrase),
    req.userId!
  );
  res.json({ ok: true });
});

function handleLocalDeleteAccount(req: AuthedRequest, res: Response): void {
  const userId = req.userId!;
  const mediaPathsToUnlink = new Set<string>();
  const affectedCoupleIdsToNotify: string[] = [];
  const coupleDirsToCleanup: string[] = [];

  const collectMediaRel = (raw: string | null | undefined) => {
    if (!raw || typeof raw !== 'string') return;
    let cleaned = raw.trim();
    if (cleaned.startsWith('/api/media/')) {
      cleaned = cleaned.slice('/api/media/'.length);
    }
    if (!cleaned || cleaned.startsWith('/src/') || cleaned.startsWith('http') || cleaned.includes('..')) return;
    mediaPathsToUnlink.add(cleaned);
  };

  db.exec('BEGIN IMMEDIATE');
  try {
    const profileRow = db.prepare(`SELECT avatar_url FROM profiles WHERE id = ?`).get(userId) as
      | { avatar_url?: string | null }
      | undefined;
    collectMediaRel(profileRow?.avatar_url);

    const relatedCouples = db
      .prepare(
        `SELECT DISTINCT c.id, c.created_by
         FROM couples c
         LEFT JOIN couple_members cm ON cm.couple_id = c.id
         WHERE c.created_by = ? OR cm.user_id = ?`
      )
      .all(userId, userId) as Array<{ id: string; created_by: string }>;

    for (const c of relatedCouples) {
      const otherActive = db
        .prepare(
          `SELECT user_id FROM couple_members
           WHERE couple_id = ? AND status = 'active' AND user_id != ?
           ORDER BY joined_at ASC LIMIT 1`
        )
        .get(c.id, userId) as { user_id: string } | undefined;

      if (otherActive) {
        if (c.created_by === userId) {
          db.prepare(`UPDATE couples SET created_by = ? WHERE id = ?`).run(otherActive.user_id, c.id);
        }

        const userMsgs = db
          .prepare(`SELECT media_path FROM messages WHERE couple_id = ? AND sender_id = ? AND media_path IS NOT NULL`)
          .all(c.id, userId) as Array<{ media_path: string }>;
        for (const m of userMsgs) collectMediaRel(m.media_path);

        const userPhotos = db
          .prepare(`SELECT storage_path FROM couple_photos WHERE couple_id = ? AND uploaded_by = ?`)
          .all(c.id, userId) as Array<{ storage_path: string }>;
        for (const p of userPhotos) collectMediaRel(p.storage_path);

        db.prepare(`DELETE FROM messages WHERE couple_id = ? AND sender_id = ?`).run(c.id, userId);
        db.prepare(`DELETE FROM couple_photos WHERE couple_id = ? AND uploaded_by = ?`).run(c.id, userId);
        db.prepare(`DELETE FROM love_letters WHERE couple_id = ? AND author_id = ?`).run(c.id, userId);
        db.prepare(`DELETE FROM secret_notes WHERE couple_id = ? AND author_id = ?`).run(c.id, userId);
        db.prepare(`DELETE FROM birthday_reminders WHERE couple_id = ? AND created_by = ?`).run(c.id, userId);
        db.prepare(`DELETE FROM anniversary_events WHERE couple_id = ? AND created_by = ?`).run(c.id, userId);
        db.prepare(`DELETE FROM todos WHERE couple_id = ? AND created_by = ?`).run(c.id, userId);
        db.prepare(`DELETE FROM bucket_list WHERE couple_id = ? AND created_by = ?`).run(c.id, userId);
        db.prepare(`DELETE FROM relationship_checkins WHERE couple_id = ? AND user_id = ?`).run(c.id, userId);
        db.prepare(`DELETE FROM couple_moods WHERE couple_id = ? AND user_id = ?`).run(c.id, userId);
        db.prepare(`DELETE FROM invitations WHERE couple_id = ? AND created_by = ?`).run(c.id, userId);
        db.prepare(`DELETE FROM notifications WHERE couple_id = ? AND (sender_id = ? OR recipient_id = ?)`).run(
          c.id,
          userId,
          userId
        );
        db.prepare(`DELETE FROM couple_members WHERE couple_id = ? AND user_id = ?`).run(c.id, userId);
        affectedCoupleIdsToNotify.push(c.id);
      } else {
        const allMsgs = db
          .prepare(`SELECT media_path FROM messages WHERE couple_id = ? AND media_path IS NOT NULL`)
          .all(c.id) as Array<{ media_path: string }>;
        for (const m of allMsgs) collectMediaRel(m.media_path);

        const allPhotos = db
          .prepare(`SELECT storage_path FROM couple_photos WHERE couple_id = ?`)
          .all(c.id) as Array<{ storage_path: string }>;
        for (const p of allPhotos) collectMediaRel(p.storage_path);

        coupleDirsToCleanup.push(c.id);
        db.prepare(`DELETE FROM couples WHERE id = ?`).run(c.id);
      }
    }

    db.prepare(`DELETE FROM notifications WHERE sender_id = ? OR recipient_id = ?`).run(userId, userId);
    db.prepare(`DELETE FROM push_subscriptions WHERE user_id = ?`).run(userId);
    db.prepare(`DELETE FROM profiles WHERE id = ?`).run(userId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to delete account permanently.' });
    return;
  }

  for (const rel of mediaPathsToUnlink) {
    const resolved = path.resolve(UPLOADS_DIR, rel);
    if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
      try {
        fs.unlinkSync(resolved);
      } catch {
        // ignore file cleanup failure
      }
    }
  }

  for (const cid of coupleDirsToCleanup) {
    const dir = path.resolve(UPLOADS_DIR, cid);
    if (dir.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(dir)) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        // ignore directory cleanup failure
      }
    }
  }

  for (const cid of affectedCoupleIdsToNotify) {
    broadcastToCouple(cid, 'sync:couple', {}, userId);
    broadcastToCouple(cid, 'sync:messages', {}, userId);
    broadcastToCouple(cid, 'sync:memories', {}, userId);
    broadcastToCouple(cid, 'sync:letters', {}, userId);
    broadcastToCouple(cid, 'sync:notes', {}, userId);
  }

  clearSessionCookie(req, res);
  res.json({ ok: true });
}

app.delete('/api/account', requireCsrfHeader, requireAuth, handleLocalDeleteAccount);
app.post('/api/account/delete', requireCsrfHeader, requireAuth, handleLocalDeleteAccount);

// ============================================================================
// PROFILE & SETTINGS
// ============================================================================
app.patch('/api/profile', requireCsrfHeader, requireAuth, (req: AuthedRequest, res) => {
  const displayName = sanitizeText(req.body?.display_name, 80);
  const nickname = sanitizeText(req.body?.nickname, 60) || null;
  const birthday = sanitizeText(req.body?.birthday, 20) || null;
  const bio = sanitizeText(req.body?.bio, 300);
  const avatarUrl = sanitizeText(req.body?.avatar_url, 300) || null;

  if (!displayName) {
    res.status(400).json({ error: 'Display name is required.' });
    return;
  }

  db.prepare(
    `UPDATE profiles
     SET display_name = ?, nickname = ?, birthday = ?, bio = ?, avatar_url = COALESCE(?, avatar_url), updated_at = datetime('now')
     WHERE id = ?`
  ).run(displayName, nickname, birthday, bio, avatarUrl, req.userId!);

  if (req.coupleId) {
    db.prepare(`UPDATE couple_members SET nickname = ? WHERE couple_id = ? AND user_id = ?`).run(
      nickname,
      req.coupleId,
      req.userId!
    );
    broadcastToCouple(req.coupleId, 'sync:couple', {});
  }

  res.json(buildSessionPayload(req.userId!));
});

app.patch('/api/settings', requireCsrfHeader, requireAuth, (req: AuthedRequest, res) => {
  const allowedThemes = ['blush-cream', 'lavender-dusk', 'peach-blossom', 'sage-botanical', 'midnight-rose'];
  const themePreset = allowedThemes.includes(req.body?.theme_preset) ? req.body.theme_preset : 'blush-cream';
  const darkMode = req.body?.dark_mode ? 1 : 0;
  const notificationsEnabled = req.body?.notifications_enabled === false ? 0 : 1;
  const soundEnabled = req.body?.sound_enabled === false ? 0 : 1;

  db.prepare(
    `INSERT INTO user_settings (user_id, theme_preset, dark_mode, notifications_enabled, sound_enabled, updated_at)
     VALUES (?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(user_id) DO UPDATE SET
       theme_preset = excluded.theme_preset,
       dark_mode = excluded.dark_mode,
       notifications_enabled = excluded.notifications_enabled,
       sound_enabled = excluded.sound_enabled,
       updated_at = datetime('now')`
  ).run(req.userId!, themePreset, darkMode, notificationsEnabled, soundEnabled);

  res.json(buildSessionPayload(req.userId!));
});

// ============================================================================
// COUPLE PAIRING, INVITATIONS & UNPAIRING (2-MEMBER STRICT LIMIT)
// ============================================================================
app.post('/api/couple/create', requireCsrfHeader, requireAuth, (req: AuthedRequest, res) => {
  if (req.coupleId) {
    res.status(409).json({ error: 'You already belong to an active couple space.' });
    return;
  }

  const name = sanitizeText(req.body?.name, 100);
  const togetherSince = sanitizeText(req.body?.together_since, 20) || new Date().toISOString().slice(0, 10);
  const anniversaryDate = sanitizeText(req.body?.anniversary_date, 20) || togetherSince;
  const allowedThemes = ['blush-cream', 'lavender-dusk', 'peach-blossom', 'sage-botanical', 'midnight-rose'];
  const themePreset = allowedThemes.includes(req.body?.theme_preset) ? req.body.theme_preset : 'blush-cream';
  const emblemUrl = sanitizeText(req.body?.emblem_url, 300) || '/src/assets/images/avatar_cosmic_cat_1797115213009.jpg';

  if (!name) {
    res.status(400).json({ error: 'Please name your couple space.' });
    return;
  }

  const coupleId = crypto.randomUUID();
  const memberId = crypto.randomUUID();
  const inviteId = crypto.randomUUID();
  const inviteCode = generateInviteCode();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `INSERT INTO couples (id, name, together_since, anniversary_date, theme_preset, emblem_url, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(coupleId, name, togetherSince, anniversaryDate, themePreset, emblemUrl, req.userId!);

    db.prepare(
      `INSERT INTO couple_members (id, couple_id, user_id, role, status)
       VALUES (?, ?, ?, 'creator', 'active')`
    ).run(memberId, coupleId, req.userId!);

    db.prepare(
      `INSERT INTO invitations (id, couple_id, code, created_by, expires_at, max_uses, used_count)
       VALUES (?, ?, ?, ?, ?, 1, 0)`
    ).run(inviteId, coupleId, inviteCode, req.userId!, expiresAt);

    db.prepare(`UPDATE user_presence SET couple_id = ? WHERE user_id = ?`).run(coupleId, req.userId!);

    db.prepare(
      `INSERT INTO anniversary_events (id, couple_id, created_by, title, event_date, event_type, description, recurring_yearly)
       VALUES (?, ?, ?, 'Our Anniversary', ?, 'anniversary', 'Celebrating the day our story began.', 1)`
    ).run(crypto.randomUUID(), coupleId, req.userId!, anniversaryDate);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: 'Could not create couple space.' });
    return;
  }

  res.status(201).json({
    session: buildSessionPayload(req.userId!),
    inviteCode,
  });
});

app.post('/api/couple/join', requireCsrfHeader, requireAuth, (req: AuthedRequest, res) => {
  if (req.coupleId) {
    res.status(409).json({ error: 'You are already paired in an active couple space.' });
    return;
  }

  const rawCode = sanitizeText(req.body?.code, 24).toUpperCase().replace(/\s+/g, '');
  const normalizedCode = rawCode.includes('-') || rawCode.length !== 8
    ? rawCode
    : `${rawCode.slice(0, 4)}-${rawCode.slice(4)}`;

  if (!normalizedCode || normalizedCode.length < 6) {
    res.status(400).json({ error: 'Please enter a valid invitation code.' });
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const inv = db
      .prepare(
        `SELECT * FROM invitations
         WHERE (code = ? OR replace(code, '-', '') = ?)
           AND is_revoked = 0
           AND used_count < max_uses`
      )
      .get(normalizedCode, rawCode.replace(/-/g, '')) as
      | { id: string; couple_id: string; expires_at: string; created_by: string }
      | undefined;

    if (!inv || new Date(inv.expires_at).getTime() < Date.now()) {
      db.exec('ROLLBACK');
      res.status(404).json({ error: 'Invitation code is invalid, expired, or already used.' });
      return;
    }

    const activeCountRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM couple_members WHERE couple_id = ? AND status = 'active'`)
      .get(inv.couple_id) as { cnt: number };

    if (activeCountRow.cnt >= 2) {
      db.exec('ROLLBACK');
      res.status(403).json({ error: 'This couple space already has two active partners.' });
      return;
    }

    const existingMember = db
      .prepare(`SELECT id FROM couple_members WHERE couple_id = ? AND user_id = ?`)
      .get(inv.couple_id, req.userId!) as { id: string } | undefined;

    if (existingMember) {
      db.prepare(`UPDATE couple_members SET status = 'active', joined_at = datetime('now') WHERE id = ?`).run(
        existingMember.id
      );
    } else {
      db.prepare(
        `INSERT INTO couple_members (id, couple_id, user_id, role, status)
         VALUES (?, ?, ?, 'partner', 'active')`
      ).run(crypto.randomUUID(), inv.couple_id, req.userId!);
    }

    db.prepare(`UPDATE invitations SET used_count = 1, used_by = ?, used_at = datetime('now') WHERE id = ?`).run(
      req.userId!,
      inv.id
    );

    db.prepare(`UPDATE user_presence SET couple_id = ? WHERE user_id = ?`).run(inv.couple_id, req.userId!);

    const joiner = db
      .prepare(`SELECT display_name FROM profiles WHERE id = ?`)
      .get(req.userId!) as { display_name: string };

    db.prepare(
      `INSERT INTO notifications (id, couple_id, recipient_id, sender_id, type, title, body)
       VALUES (?, ?, ?, ?, 'system', 'Your partner joined!', ?)`
    ).run(
      crypto.randomUUID(),
      inv.couple_id,
      inv.created_by,
      req.userId!,
      `${joiner.display_name} entered your private universe.`
    );

    db.exec('COMMIT');

    broadcastToCouple(inv.couple_id, 'sync:couple', {});
    broadcastToCouple(inv.couple_id, 'sync:notifications', {});
  } catch (err) {
    db.exec('ROLLBACK');
    const message = err instanceof Error && err.message.includes('COUPLE_FULL')
      ? 'This couple space already has two active partners.'
      : 'Could not join couple space.';
    res.status(403).json({ error: message });
    return;
  }

  res.json(buildSessionPayload(req.userId!));
});

app.post('/api/couple/leave', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const coupleId = req.coupleId!;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`UPDATE couple_members SET status = 'left' WHERE couple_id = ? AND user_id = ?`).run(
      coupleId,
      req.userId!
    );
    db.prepare(`UPDATE user_presence SET couple_id = NULL WHERE user_id = ?`).run(req.userId!);
    db.exec('COMMIT');
  } catch {
    db.exec('ROLLBACK');
    res.status(500).json({ error: 'Unable to leave couple space.' });
    return;
  }

  broadcastToCouple(coupleId, 'sync:couple', {});
  res.json(buildSessionPayload(req.userId!));
});

app.patch('/api/couple', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const name = sanitizeText(req.body?.name, 100);
  const togetherSince = sanitizeText(req.body?.together_since, 20);
  const anniversaryDate = sanitizeText(req.body?.anniversary_date, 20);
  const emblemUrl = sanitizeText(req.body?.emblem_url, 300) || null;

  if (!name || !togetherSince || !anniversaryDate) {
    res.status(400).json({ error: 'Space name, start date, and anniversary date are required.' });
    return;
  }

  db.prepare(
    `UPDATE couples
     SET name = ?, together_since = ?, anniversary_date = ?, emblem_url = COALESCE(?, emblem_url), updated_at = datetime('now')
     WHERE id = ?`
  ).run(name, togetherSince, anniversaryDate, emblemUrl, req.coupleId!);

  broadcastToCouple(req.coupleId!, 'sync:couple', {});
  res.json(buildSessionPayload(req.userId!));
});

app.get('/api/couple/invitations', requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT id, couple_id, code, created_by, expires_at, max_uses, used_count, used_by, is_revoked, created_at
       FROM invitations WHERE couple_id = ? ORDER BY created_at DESC LIMIT 10`
    )
    .all(req.coupleId!) as Array<Record<string, unknown>>;

  res.json(rows.map((r) => ({ ...r, is_revoked: Boolean(r.is_revoked) })));
});

app.post('/api/couple/invitations', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const activeCnt = (
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM couple_members WHERE couple_id = ? AND status = 'active'`)
      .get(req.coupleId!) as { cnt: number }
  ).cnt;

  if (activeCnt >= 2) {
    res.status(400).json({ error: 'Both partner slots are already filled.' });
    return;
  }

  const code = generateInviteCode();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const id = crypto.randomUUID();

  db.prepare(
    `INSERT INTO invitations (id, couple_id, code, created_by, expires_at, max_uses, used_count)
     VALUES (?, ?, ?, ?, ?, 1, 0)`
  ).run(id, req.coupleId!, code, req.userId!, expiresAt);

  const created = db.prepare(`SELECT * FROM invitations WHERE id = ?`).get(id) as Record<string, unknown>;
  res.status(201).json({ ...created, is_revoked: Boolean(created.is_revoked) });
});

app.post('/api/couple/invitations/:id/revoke', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  db.prepare(`UPDATE invitations SET is_revoked = 1 WHERE id = ? AND couple_id = ?`).run(
    req.params.id,
    req.coupleId!
  );
  res.json({ ok: true });
});

// ============================================================================
// PRIVATE MEDIA UPLOAD & AUTHENTICATED SERVING
// ============================================================================
app.post(
  '/api/media/upload',
  requireCsrfHeader,
  requireAuth,
  requireCouple,
  (req: AuthedRequest, res: Response, next: NextFunction) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Upload failed.' });
        return;
      }
      next();
    });
  },
  (req: AuthedRequest, res: Response) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please select an image file.' });
      return;
    }

    const ext = ALLOWED_IMAGE_MIME[file.mimetype];
    if (!ext) {
      res.status(400).json({ error: 'Unsupported image format.' });
      return;
    }

    const coupleDir = path.resolve(UPLOADS_DIR, req.coupleId!);
    if (!coupleDir.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid upload path.' });
      return;
    }
    if (!fs.existsSync(coupleDir)) {
      fs.mkdirSync(coupleDir, { recursive: true });
    }

    const filename = `${crypto.randomUUID()}.${ext}`;
    const targetPath = path.resolve(coupleDir, filename);
    if (!targetPath.startsWith(coupleDir + path.sep)) {
      res.status(400).json({ error: 'Invalid file target.' });
      return;
    }

    fs.writeFileSync(targetPath, file.buffer);
    const storagePath = `${req.coupleId!}/${filename}`;
    res.status(201).json({
      storage_path: storagePath,
      signed_url: `/api/media/${storagePath}`,
    });
  }
);

app.get('/api/media/:coupleId/:filename', requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const { coupleId, filename } = req.params;
  if (coupleId !== req.coupleId) {
    res.status(403).json({ error: 'Access denied to another couple’s private media.' });
    return;
  }
  if (!/^[a-f0-9-]+\.(jpg|png|webp|gif)$/i.test(filename)) {
    res.status(400).json({ error: 'Invalid filename.' });
    return;
  }
  const targetPath = path.resolve(UPLOADS_DIR, coupleId, filename);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(targetPath)) {
    res.status(404).json({ error: 'Media not found.' });
    return;
  }
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.sendFile(targetPath);
});

// ============================================================================
// REAL-TIME CHAT, REACTIONS & READ RECEIPTS
// ============================================================================
function getHydratedMessages(coupleId: string) {
  const rows = db
    .prepare(
      `SELECT id, couple_id, sender_id, content, message_type, media_path, sticker_id, reply_to_id, created_at
       FROM messages WHERE couple_id = ? ORDER BY created_at ASC`
    )
    .all(coupleId) as Array<Record<string, unknown>>;

  const reactions = db
    .prepare(`SELECT id, message_id, user_id, emoji FROM message_reactions WHERE couple_id = ?`)
    .all(coupleId) as Array<{ id: string; message_id: string; user_id: string; emoji: string }>;

  const reads = db
    .prepare(`SELECT message_id, user_id, read_at FROM message_reads WHERE couple_id = ?`)
    .all(coupleId) as Array<{ message_id: string; user_id: string; read_at: string }>;

  const reactionsByMsg = new Map<string, typeof reactions>();
  for (const r of reactions) {
    const arr = reactionsByMsg.get(r.message_id) ?? [];
    arr.push(r);
    reactionsByMsg.set(r.message_id, arr);
  }

  const readsByMsg = new Map<string, typeof reads>();
  for (const rd of reads) {
    const arr = readsByMsg.get(rd.message_id) ?? [];
    arr.push(rd);
    readsByMsg.set(rd.message_id, arr);
  }

  return rows.map((m) => ({
    ...m,
    media_url: m.media_path ? `/api/media/${m.media_path}` : null,
    reactions: reactionsByMsg.get(m.id as string) ?? [],
    reads: readsByMsg.get(m.id as string) ?? [],
  }));
}

app.get('/api/messages', requireAuth, requireCouple, (req: AuthedRequest, res) => {
  res.json(getHydratedMessages(req.coupleId!));
});

app.post('/api/messages', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const messageType = ['text', 'photo', 'sticker'].includes(req.body?.message_type)
    ? req.body.message_type
    : 'text';
  const content = sanitizeText(req.body?.content, 4000);
  const mediaPath = sanitizeText(req.body?.media_path, 300) || null;
  const stickerId = sanitizeText(req.body?.sticker_id, 64) || null;
  const replyToId = sanitizeText(req.body?.reply_to_id, 80) || null;

  if (messageType === 'text' && !content) {
    res.status(400).json({ error: 'Message cannot be empty.' });
    return;
  }
  if (messageType === 'photo' && (!mediaPath || !mediaPath.startsWith(`${req.coupleId!}/`))) {
    res.status(400).json({ error: 'Valid private photo path is required.' });
    return;
  }

  if (replyToId) {
    const parent = db
      .prepare(`SELECT id FROM messages WHERE id = ? AND couple_id = ?`)
      .get(replyToId, req.coupleId!);
    if (!parent) {
      res.status(400).json({ error: 'Reply target message not found.' });
      return;
    }
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO messages (id, couple_id, sender_id, content, message_type, media_path, sticker_id, reply_to_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, req.coupleId!, req.userId!, content, messageType, mediaPath, stickerId, replyToId, now, now);

  const created = {
    id,
    couple_id: req.coupleId!,
    sender_id: req.userId!,
    content,
    message_type: messageType,
    media_path: mediaPath,
    media_url: mediaPath ? `/api/media/${mediaPath}` : null,
    sticker_id: stickerId,
    reply_to_id: replyToId,
    created_at: now,
    reactions: [],
    reads: [],
  };

  broadcastToCouple(req.coupleId!, 'sync:messages', { action: 'insert', message: created });
  res.status(201).json(created);
});

app.delete('/api/messages/:id', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const result = db
    .prepare(`DELETE FROM messages WHERE id = ? AND couple_id = ? AND sender_id = ?`)
    .run(req.params.id, req.coupleId!, req.userId!);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Message not found or not owned by you.' });
    return;
  }
  broadcastToCouple(req.coupleId!, 'sync:messages', { action: 'delete', messageId: req.params.id });
  res.json({ ok: true });
});

app.post('/api/messages/:id/reactions', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const emoji = sanitizeText(req.body?.emoji, 16);
  if (!emoji) {
    res.status(400).json({ error: 'Emoji is required.' });
    return;
  }

  const msg = db
    .prepare(`SELECT id FROM messages WHERE id = ? AND couple_id = ?`)
    .get(req.params.id, req.coupleId!);
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }

  const existing = db
    .prepare(`SELECT id FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?`)
    .get(req.params.id, req.userId!, emoji) as { id: string } | undefined;

  if (existing) {
    db.prepare(`DELETE FROM message_reactions WHERE id = ?`).run(existing.id);
  } else {
    db.prepare(
      `INSERT INTO message_reactions (id, couple_id, message_id, user_id, emoji) VALUES (?, ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), req.coupleId!, req.params.id, req.userId!, emoji);
  }

  broadcastToCouple(req.coupleId!, 'sync:messages', { action: 'refresh' });
  res.json({ ok: true });
});

app.post('/api/messages/read', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const unread = db
    .prepare(
      `SELECT m.id FROM messages m
       WHERE m.couple_id = ? AND m.sender_id != ?
         AND NOT EXISTS (SELECT 1 FROM message_reads r WHERE r.message_id = m.id AND r.user_id = ?)`
    )
    .all(req.coupleId!, req.userId!, req.userId!) as Array<{ id: string }>;

  if (unread.length > 0) {
    const stmt = db.prepare(
      `INSERT OR IGNORE INTO message_reads (id, couple_id, message_id, user_id, read_at)
       VALUES (?, ?, ?, ?, ?)`
    );
    const now = new Date().toISOString();
    db.exec('BEGIN');
    try {
      for (const row of unread) {
        stmt.run(crypto.randomUUID(), req.coupleId!, row.id, req.userId!, now);
      }
      db.exec('COMMIT');
    } catch {
      db.exec('ROLLBACK');
    }
    broadcastToCouple(req.coupleId!, 'sync:messages', { action: 'read' });
  }
  res.json({ marked: unread.length });
});

// ============================================================================
// COUPLE PHOTOS GALLERY
// ============================================================================
app.get('/api/photos', requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(`SELECT * FROM couple_photos WHERE couple_id = ? ORDER BY created_at DESC`)
    .all(req.coupleId!) as Array<Record<string, unknown>>;
  res.json(
    rows.map((p) => ({
      ...p,
      is_favorite: Boolean(p.is_favorite),
      signed_url: `/api/media/${p.storage_path}`,
    }))
  );
});

app.post('/api/photos', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const storagePath = sanitizeText(req.body?.storage_path, 300);
  const caption = sanitizeText(req.body?.caption, 300);
  const album = ['Everyday', 'Dates', 'Trips', 'Milestones'].includes(req.body?.album)
    ? req.body.album
    : 'Everyday';
  const takenOn = sanitizeText(req.body?.taken_on, 20) || null;

  if (!storagePath || !storagePath.startsWith(`${req.coupleId!}/`)) {
    res.status(400).json({ error: 'Valid private photo upload is required.' });
    return;
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO couple_photos (id, couple_id, uploaded_by, storage_path, caption, album, taken_on, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, req.coupleId!, req.userId!, storagePath, caption, album, takenOn, now);

  broadcastToCouple(req.coupleId!, 'sync:photos', {});
  res.status(201).json({
    id,
    couple_id: req.coupleId!,
    uploaded_by: req.userId!,
    storage_path: storagePath,
    signed_url: `/api/media/${storagePath}`,
    caption,
    album,
    taken_on: takenOn,
    is_favorite: false,
    created_at: now,
  });
});

app.patch('/api/photos/:id', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const isFav = req.body?.is_favorite ? 1 : 0;
  db.prepare(`UPDATE couple_photos SET is_favorite = ? WHERE id = ? AND couple_id = ?`).run(
    isFav,
    req.params.id,
    req.coupleId!
  );
  broadcastToCouple(req.coupleId!, 'sync:photos', {});
  res.json({ ok: true });
});

app.delete('/api/photos/:id', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const row = db
    .prepare(`SELECT storage_path FROM couple_photos WHERE id = ? AND couple_id = ?`)
    .get(req.params.id, req.coupleId!) as { storage_path: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Photo not found.' });
    return;
  }
  db.prepare(`DELETE FROM couple_photos WHERE id = ? AND couple_id = ?`).run(req.params.id, req.coupleId!);
  const targetPath = path.resolve(UPLOADS_DIR, row.storage_path);
  if (targetPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(targetPath)) {
    fs.unlinkSync(targetPath);
  }
  broadcastToCouple(req.coupleId!, 'sync:photos', {});
  res.json({ ok: true });
});

// ============================================================================
// LOVE LETTERS & SECRET NOTES
// ============================================================================
app.get('/api/letters', requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(`SELECT * FROM love_letters WHERE couple_id = ? ORDER BY created_at DESC`)
    .all(req.coupleId!) as Array<Record<string, unknown>>;
  res.json(rows.map((r) => ({ ...r, is_opened: Boolean(r.is_opened) })));
});

app.post('/api/letters', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const category = ['open_when', 'anniversary', 'birthday', 'just_because'].includes(req.body?.category)
    ? req.body.category
    : 'just_because';
  const title = sanitizeText(req.body?.title, 140);
  const openWhenCondition = sanitizeText(req.body?.open_when_condition, 160) || null;
  const content = sanitizeText(req.body?.content, 8000);
  const unlockAt = sanitizeText(req.body?.unlock_at, 40) || null;
  const sealColor = ['rose', 'gold', 'sage', 'plum'].includes(req.body?.seal_color) ? req.body.seal_color : 'rose';

  if (!title || !content) {
    res.status(400).json({ error: 'Title and letter content are required.' });
    return;
  }

  const partner = db
    .prepare(`SELECT user_id FROM couple_members WHERE couple_id = ? AND user_id != ? AND status = 'active' LIMIT 1`)
    .get(req.coupleId!, req.userId!) as { user_id: string } | undefined;

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO love_letters (id, couple_id, author_id, recipient_id, category, title, open_when_condition, content, unlock_at, seal_color, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, req.coupleId!, req.userId!, partner?.user_id ?? null, category, title, openWhenCondition, content, unlockAt, sealColor, now);

  if (partner) {
    const sender = db.prepare(`SELECT display_name FROM profiles WHERE id = ?`).get(req.userId!) as {
      display_name: string;
    };
    db.prepare(
      `INSERT INTO notifications (id, couple_id, recipient_id, sender_id, type, title, body)
       VALUES (?, ?, ?, ?, 'love_letter', ?, ?)`
    ).run(
      crypto.randomUUID(),
      req.coupleId!,
      partner.user_id,
      req.userId!,
      `New letter from ${sender.display_name}`,
      title
    );
    broadcastToCouple(req.coupleId!, 'sync:notifications', {});
  }

  broadcastToCouple(req.coupleId!, 'sync:letters', {});
  res.status(201).json({ id });
});

app.post('/api/letters/:id/open', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const row = db
    .prepare(`SELECT unlock_at FROM love_letters WHERE id = ? AND couple_id = ?`)
    .get(req.params.id, req.coupleId!) as { unlock_at: string | null } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Letter not found.' });
    return;
  }
  if (row.unlock_at && new Date(row.unlock_at).getTime() > Date.now()) {
    res.status(403).json({ error: 'This letter is sealed until its unlock date.' });
    return;
  }
  db.prepare(`UPDATE love_letters SET is_opened = 1, opened_at = datetime('now') WHERE id = ? AND couple_id = ?`).run(
    req.params.id,
    req.coupleId!
  );
  broadcastToCouple(req.coupleId!, 'sync:letters', {});
  res.json({ ok: true });
});

function registerCoupleDeleteRoute(
  routePath: string,
  table:
    | 'love_letters'
    | 'secret_notes'
    | 'birthday_reminders'
    | 'anniversary_events'
    | 'todos'
    | 'bucket_list',
  syncEvent: string
): void {
  const stmt = db.prepare(`DELETE FROM ${table} WHERE id = ? AND couple_id = ?`);
  app.delete(routePath, requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
    stmt.run(req.params.id, req.coupleId!);
    broadcastToCouple(req.coupleId!, syncEvent, {});
    res.json({ ok: true });
  });
}

registerCoupleDeleteRoute('/api/letters/:id', 'love_letters', 'sync:letters');

app.get('/api/notes', requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(`SELECT * FROM secret_notes WHERE couple_id = ? ORDER BY is_pinned DESC, created_at DESC`)
    .all(req.coupleId!) as Array<Record<string, unknown>>;
  res.json(rows.map((r) => ({ ...r, is_pinned: Boolean(r.is_pinned) })));
});

app.post('/api/notes', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const title = sanitizeText(req.body?.title, 120);
  const content = sanitizeText(req.body?.content, 4000);
  const isPinned = req.body?.is_pinned ? 1 : 0;
  const revealAfter = sanitizeText(req.body?.reveal_after, 40) || null;
  if (!title || !content) {
    res.status(400).json({ error: 'Title and note text are required.' });
    return;
  }
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO secret_notes (id, couple_id, author_id, title, content, is_pinned, reveal_after)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, req.coupleId!, req.userId!, title, content, isPinned, revealAfter);
  broadcastToCouple(req.coupleId!, 'sync:notes', {});

  if (!revealAfter) {
    const partner = db
      .prepare(`SELECT user_id FROM couple_members WHERE couple_id = ? AND user_id != ? AND status = 'active' LIMIT 1`)
      .get(req.coupleId!, req.userId!) as { user_id: string } | undefined;
    if (partner) {
      const sender = db.prepare(`SELECT display_name, nickname FROM profiles WHERE id = ?`).get(req.userId!) as {
        display_name: string;
        nickname: string | null;
      };
      const senderLabel = sender?.nickname || sender?.display_name || 'Your partner';
      const notifId = crypto.randomUUID();
      const notifTitle = `${senderLabel} left you a note`;
      db.prepare(
        `INSERT INTO notifications (id, couple_id, recipient_id, sender_id, type, title, body, created_at)
         VALUES (?, ?, ?, ?, 'system', ?, ?, ?)`
      ).run(notifId, req.coupleId!, partner.user_id, req.userId!, notifTitle, title, new Date().toISOString());
      broadcastToCouple(
        req.coupleId!,
        'sync:notifications',
        { id: notifId, type: 'system', title: notifTitle, body: title, senderId: req.userId! },
        req.userId!
      );
      void sendPushToUser(partner.user_id, {
        title: notifTitle,
        body: title,
        tag: `olu-note-${notifId}`,
      });
    }
  }

  res.status(201).json({ id });
});

app.patch('/api/notes/:id', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const isPinned = req.body?.is_pinned ? 1 : 0;
  db.prepare(`UPDATE secret_notes SET is_pinned = ?, updated_at = datetime('now') WHERE id = ? AND couple_id = ?`).run(
    isPinned,
    req.params.id,
    req.coupleId!
  );
  broadcastToCouple(req.coupleId!, 'sync:notes', {});
  res.json({ ok: true });
});

registerCoupleDeleteRoute('/api/notes/:id', 'secret_notes', 'sync:notes');

// ============================================================================
// BIRTHDAYS, CALENDAR EVENTS, TO-DOS, BUCKET LIST, CHECK-INS
// ============================================================================
app.get('/api/birthdays', requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(`SELECT * FROM birthday_reminders WHERE couple_id = ? ORDER BY birth_date ASC`)
    .all(req.coupleId!);
  res.json(rows);
});

app.post('/api/birthdays', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const personName = sanitizeText(req.body?.person_name, 80);
  const birthDate = sanitizeText(req.body?.birth_date, 20);
  const notes = sanitizeText(req.body?.notes, 500);
  const giftIdeas = sanitizeText(req.body?.gift_ideas, 500);
  if (!personName || !birthDate) {
    res.status(400).json({ error: 'Name and birth date are required.' });
    return;
  }
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO birthday_reminders (id, couple_id, created_by, person_name, birth_date, notes, gift_ideas)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, req.coupleId!, req.userId!, personName, birthDate, notes, giftIdeas);
  broadcastToCouple(req.coupleId!, 'sync:birthdays', {});
  res.status(201).json({ id });
});

registerCoupleDeleteRoute('/api/birthdays/:id', 'birthday_reminders', 'sync:birthdays');

app.get('/api/events', requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(`SELECT * FROM anniversary_events WHERE couple_id = ? ORDER BY event_date ASC`)
    .all(req.coupleId!) as Array<Record<string, unknown>>;
  res.json(rows.map((r) => ({ ...r, recurring_yearly: Boolean(r.recurring_yearly) })));
});

app.post('/api/events', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const title = sanitizeText(req.body?.title, 120);
  const eventDate = sanitizeText(req.body?.event_date, 20);
  const eventType = ['anniversary', 'date_night', 'trip', 'milestone', 'reminder'].includes(req.body?.event_type)
    ? req.body.event_type
    : 'date_night';
  const description = sanitizeText(req.body?.description, 600);
  const location = sanitizeText(req.body?.location, 160);
  const recurringYearly = req.body?.recurring_yearly ? 1 : 0;
  if (!title || !eventDate) {
    res.status(400).json({ error: 'Event title and date are required.' });
    return;
  }
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO anniversary_events (id, couple_id, created_by, title, event_date, event_type, description, location, recurring_yearly)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, req.coupleId!, req.userId!, title, eventDate, eventType, description, location, recurringYearly);
  broadcastToCouple(req.coupleId!, 'sync:events', {});
  res.status(201).json({ id });
});

registerCoupleDeleteRoute('/api/events/:id', 'anniversary_events', 'sync:events');

app.get('/api/todos', requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(`SELECT * FROM todos WHERE couple_id = ? ORDER BY is_completed ASC, created_at DESC`)
    .all(req.coupleId!) as Array<Record<string, unknown>>;
  res.json(rows.map((r) => ({ ...r, is_completed: Boolean(r.is_completed) })));
});

app.post('/api/todos', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const title = sanitizeText(req.body?.title, 160);
  const category = ['Together', 'Home', 'Date Night', 'Errands', 'Gifts'].includes(req.body?.category)
    ? req.body.category
    : 'Together';
  const assignedTo = sanitizeText(req.body?.assigned_to, 80) || null;
  const dueDate = sanitizeText(req.body?.due_date, 20) || null;
  if (!title) {
    res.status(400).json({ error: 'Task title is required.' });
    return;
  }
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO todos (id, couple_id, created_by, assigned_to, title, category, due_date)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, req.coupleId!, req.userId!, assignedTo, title, category, dueDate);
  broadcastToCouple(req.coupleId!, 'sync:todos', {});
  res.status(201).json({ id });
});

app.patch('/api/todos/:id', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const isCompleted = req.body?.is_completed ? 1 : 0;
  db.prepare(
    `UPDATE todos
     SET is_completed = ?, completed_by = ?, completed_at = CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END
     WHERE id = ? AND couple_id = ?`
  ).run(isCompleted, isCompleted ? req.userId! : null, isCompleted, req.params.id, req.coupleId!);
  broadcastToCouple(req.coupleId!, 'sync:todos', {});
  res.json({ ok: true });
});

registerCoupleDeleteRoute('/api/todos/:id', 'todos', 'sync:todos');

app.get('/api/bucket-list', requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(`SELECT * FROM bucket_list WHERE couple_id = ? ORDER BY is_completed ASC, created_at DESC`)
    .all(req.coupleId!) as Array<Record<string, unknown>>;
  res.json(rows.map((r) => ({ ...r, is_completed: Boolean(r.is_completed) })));
});

app.post('/api/bucket-list', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const title = sanitizeText(req.body?.title, 160);
  const description = sanitizeText(req.body?.description, 500);
  const category = ['Adventures', 'Travel', 'Home', 'Food', 'Milestones'].includes(req.body?.category)
    ? req.body.category
    : 'Adventures';
  const targetSeason = sanitizeText(req.body?.target_season, 60);
  if (!title) {
    res.status(400).json({ error: 'Dream title is required.' });
    return;
  }
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO bucket_list (id, couple_id, created_by, title, description, category, target_season)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, req.coupleId!, req.userId!, title, description, category, targetSeason);
  broadcastToCouple(req.coupleId!, 'sync:bucket', {});
  res.status(201).json({ id });
});

app.patch('/api/bucket-list/:id', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const isCompleted = req.body?.is_completed ? 1 : 0;
  const memoryNote = sanitizeText(req.body?.memory_note, 500);
  db.prepare(
    `UPDATE bucket_list
     SET is_completed = ?, memory_note = COALESCE(NULLIF(?, ''), memory_note),
         completed_at = CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END
     WHERE id = ? AND couple_id = ?`
  ).run(isCompleted, memoryNote, isCompleted, req.params.id, req.coupleId!);
  broadcastToCouple(req.coupleId!, 'sync:bucket', {});
  res.json({ ok: true });
});

registerCoupleDeleteRoute('/api/bucket-list/:id', 'bucket_list', 'sync:bucket');

app.get('/api/checkins', requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(`SELECT * FROM relationship_checkins WHERE couple_id = ? ORDER BY checkin_date DESC, created_at DESC`)
    .all(req.coupleId!);
  res.json(rows);
});

app.post('/api/checkins', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const score = Math.min(10, Math.max(1, Number(req.body?.connection_score) || 8));
  const gratitudeNote = sanitizeText(req.body?.gratitude_note, 1000);
  const needsNote = sanitizeText(req.body?.needs_note, 1000);
  const highlight = sanitizeText(req.body?.highlight, 1000);
  const loveLanguage = sanitizeText(req.body?.love_language, 60) || 'Quality Time';
  const checkinDate = sanitizeText(req.body?.checkin_date, 20) || new Date().toISOString().slice(0, 10);

  if (!gratitudeNote && !highlight) {
    res.status(400).json({ error: 'Share a gratitude note or highlight for your check-in.' });
    return;
  }

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO relationship_checkins (id, couple_id, user_id, checkin_date, connection_score, gratitude_note, needs_note, highlight, love_language)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, req.coupleId!, req.userId!, checkinDate, score, gratitudeNote, needsNote, highlight, loveLanguage);

  broadcastToCouple(req.coupleId!, 'sync:checkins', {});
  res.status(201).json({ id });
});

app.delete('/api/checkins/:id', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  db.prepare(`DELETE FROM relationship_checkins WHERE id = ? AND couple_id = ? AND user_id = ?`).run(
    req.params.id,
    req.coupleId!,
    req.userId!
  );
  broadcastToCouple(req.coupleId!, 'sync:checkins', {});
  res.json({ ok: true });
});

// ============================================================================
// MOODS, PRESENCE & NOTIFICATIONS (VIRTUAL HUG / MISS YOU)
// ============================================================================
app.get('/api/moods', requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const rows = db.prepare(`SELECT * FROM couple_moods WHERE couple_id = ?`).all(req.coupleId!);
  res.json(rows);
});

app.post('/api/moods', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const moodKey = sanitizeText(req.body?.mood_key, 32);
  const moodLabel = sanitizeText(req.body?.mood_label, 60);
  const note = sanitizeText(req.body?.note, 160);
  if (!moodKey || !moodLabel) {
    res.status(400).json({ error: 'Mood selection is required.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO couple_moods (id, couple_id, user_id, mood_key, mood_label, note, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(couple_id, user_id) DO UPDATE SET
       mood_key = excluded.mood_key,
       mood_label = excluded.mood_label,
       note = excluded.note,
       updated_at = excluded.updated_at`
  ).run(crypto.randomUUID(), req.coupleId!, req.userId!, moodKey, moodLabel, note, now);

  broadcastToCouple(req.coupleId!, 'sync:moods', {});
  res.json({ ok: true });
});

app.get('/api/presence', requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const nowMs = Date.now();
  const rows = db
    .prepare(
      `SELECT up.user_id, up.couple_id, up.is_online, up.last_seen_at, up.current_page
       FROM user_presence up
       JOIN couple_members cm ON cm.user_id = up.user_id AND cm.couple_id = ? AND cm.status = 'active'`
    )
    .all(req.coupleId!) as Array<Record<string, unknown>>;
  res.json(
    rows.map((r) => ({
      ...r,
      // Only report online when the user has an active, visible foreground session (not background/stale DB row).
      is_online: hasActiveVisibleSocket(req.coupleId!, String(r.user_id), nowMs),
    }))
  );
});

app.post('/api/presence', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const isOnline = Boolean(req.body?.isOnline);
  const page = typeof req.body?.page === 'string' ? sanitizeText(req.body.page, 40) : undefined;
  if (!isOnline) {
    // Clear active flags on all sockets for this user immediately when app goes to background.
    const coupleMap = wsClientsByCouple.get(req.coupleId!);
    const userSet = coupleMap?.get(req.userId!);
    if (userSet) {
      for (const sock of userSet) {
        const meta = wsUserMap.get(sock);
        if (meta) meta.isActive = false;
      }
    }
  }
  setUserActivePresence(req.userId!, req.coupleId!, isOnline, page);
  res.json({ ok: true, isOnline: hasActiveVisibleSocket(req.coupleId!, req.userId!) });
});

app.get('/api/notifications', requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT * FROM notifications WHERE couple_id = ? AND recipient_id = ? ORDER BY created_at DESC LIMIT 30`
    )
    .all(req.coupleId!, req.userId!) as Array<Record<string, unknown>>;
  res.json(rows.map((r) => ({ ...r, is_read: Boolean(r.is_read) })));
});

app.post('/api/notifications/action', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  const actionType = req.body?.type === 'miss_you' ? 'miss_you' : 'virtual_hug';
  const partner = db
    .prepare(`SELECT user_id FROM couple_members WHERE couple_id = ? AND user_id != ? AND status = 'active' LIMIT 1`)
    .get(req.coupleId!, req.userId!) as { user_id: string } | undefined;

  if (!partner) {
    res.status(400).json({ error: 'Invite your partner first so they can receive your affection!' });
    return;
  }

  const sender = db.prepare(`SELECT display_name, nickname FROM profiles WHERE id = ?`).get(req.userId!) as {
    display_name: string;
    nickname: string | null;
  };
  const senderLabel = sender.nickname || sender.display_name;

  const title = actionType === 'virtual_hug' ? `${senderLabel} sent you a warm hug` : `${senderLabel} is missing you`;
  const body =
    actionType === 'virtual_hug'
      ? 'Wrapping you in a quiet, warm embrace across the distance.'
      : 'Just a gentle reminder that you are on their mind right now.';

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO notifications (id, couple_id, recipient_id, sender_id, type, title, body, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, req.coupleId!, partner.user_id, req.userId!, actionType, title, body, now);

  broadcastToCouple(
    req.coupleId!,
    'sync:notifications',
    { id, type: actionType, title, body, senderId: req.userId! },
    req.userId!
  );
  void sendPushToUser(partner.user_id, {
    title,
    body,
    tag: `olu-${actionType}-${id}`,
  });
  res.status(201).json({ id, title, body });
});

app.post('/api/notifications/read-all', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE couple_id = ? AND recipient_id = ?`).run(
    req.coupleId!,
    req.userId!
  );
  res.json({ ok: true });
});

app.delete('/api/notifications/:id', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  db.prepare(`DELETE FROM notifications WHERE id = ? AND couple_id = ? AND recipient_id = ?`).run(
    req.params.id,
    req.coupleId!,
    req.userId!
  );
  res.json({ ok: true });
});

app.delete('/api/notifications', requireCsrfHeader, requireAuth, requireCouple, (req: AuthedRequest, res) => {
  db.prepare(`DELETE FROM notifications WHERE couple_id = ? AND recipient_id = ?`).run(
    req.coupleId!,
    req.userId!
  );
  res.json({ ok: true });
});

// ============================================================================
// SECURE SERVER-SIDE SUPABASE SERVICE-ROLE ENDPOINTS
// (Uses SUPABASE_SERVICE_ROLE_KEY & SESSION_SECRET exclusively on the server)
// ============================================================================
app.get('/api/supabase/status', (_req, res) => {
  res.json({ adminConfigured: isSupabaseAdminConfigured });
});

app.post('/api/supabase/pair/create', requireCsrfHeader, async (req, res) => {
  if (!supabaseAdmin) {
    res.status(503).json({ error: 'Supabase service-role client is not configured on the server.' });
    return;
  }
  const caller = await verifySupabaseCaller(req);
  if (!caller) {
    res.status(401).json({ error: 'Valid Supabase authentication token required.' });
    return;
  }

  const name = sanitizeText(req.body?.name, 100);
  const togetherSince = sanitizeText(req.body?.together_since, 20) || new Date().toISOString().slice(0, 10);
  const anniversaryDate = sanitizeText(req.body?.anniversary_date, 20) || togetherSince;
  const allowedThemes = ['blush-cream', 'lavender-dusk', 'peach-blossom', 'sage-botanical', 'midnight-rose'];
  const themePreset = allowedThemes.includes(req.body?.theme_preset) ? req.body.theme_preset : 'blush-cream';
  const emblemUrl = sanitizeText(req.body?.emblem_url, 300) || null;

  if (!name) {
    res.status(400).json({ error: 'Please name your couple space.' });
    return;
  }

  const { data: existingMembership } = await supabaseAdmin
    .from('couple_members')
    .select('id')
    .eq('user_id', caller.id)
    .eq('status', 'active')
    .maybeSingle();

  if (existingMembership) {
    res.status(409).json({ error: 'You are already in an active couple space.' });
    return;
  }

  const { data: createdCouple, error: coupleErr } = await supabaseAdmin
    .from('couples')
    .insert({
      name,
      together_since: togetherSince,
      anniversary_date: anniversaryDate,
      theme_preset: themePreset,
      emblem_url: emblemUrl,
      created_by: caller.id,
    })
    .select('id')
    .single();

  if (coupleErr || !createdCouple) {
    res.status(500).json({ error: coupleErr?.message || 'Could not create couple space.' });
    return;
  }

  const coupleId = createdCouple.id as string;
  const { error: memberErr } = await supabaseAdmin.from('couple_members').insert({
    couple_id: coupleId,
    user_id: caller.id,
    role: 'creator',
    status: 'active',
  });

  if (memberErr) {
    await supabaseAdmin.from('couples').delete().eq('id', coupleId);
    res.status(500).json({ error: memberErr.message });
    return;
  }

  const inviteCode = generateInviteCode();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  await supabaseAdmin.from('invitations').insert({
    couple_id: coupleId,
    code: inviteCode,
    created_by: caller.id,
    expires_at: expiresAt,
    max_uses: 1,
    used_count: 0,
  });

  await supabaseAdmin.from('user_presence').upsert({ user_id: caller.id, couple_id: coupleId, is_online: false });
  await supabaseAdmin.from('anniversary_events').insert({
    couple_id: coupleId,
    created_by: caller.id,
    title: 'Our Anniversary',
    event_date: anniversaryDate,
    event_type: 'anniversary',
    description: 'Celebrating the day our story began.',
    recurring_yearly: true,
  });

  setSessionCookie(req, res, signSessionToken(caller.id));
  res.status(201).json({ couple_id: coupleId, invite_code: inviteCode });
});

app.post('/api/supabase/pair/join', requireCsrfHeader, async (req, res) => {
  if (!supabaseAdmin) {
    res.status(503).json({ error: 'Supabase service-role client is not configured on the server.' });
    return;
  }
  const caller = await verifySupabaseCaller(req);
  if (!caller) {
    res.status(401).json({ error: 'Valid Supabase authentication token required.' });
    return;
  }

  const rawCode = sanitizeText(req.body?.code, 24).toUpperCase().replace(/\s+/g, '');
  const strippedCode = rawCode.replace(/-/g, '');
  const normalizedCode =
    strippedCode.length === 8 ? `${strippedCode.slice(0, 4)}-${strippedCode.slice(4)}` : rawCode;
  const candidateCodes = Array.from(new Set([rawCode, normalizedCode, strippedCode].filter(Boolean)));

  if (!normalizedCode || strippedCode.length < 6) {
    res.status(400).json({ error: 'Please enter a valid invitation code.' });
    return;
  }

  const { data: existingMembership } = await supabaseAdmin
    .from('couple_members')
    .select('id')
    .eq('user_id', caller.id)
    .eq('status', 'active')
    .maybeSingle();

  if (existingMembership) {
    res.status(409).json({ error: 'You already belong to a couple space.' });
    return;
  }

  const { data: inv } = await supabaseAdmin
    .from('invitations')
    .select('*')
    .in('code', candidateCodes)
    .eq('is_revoked', false)
    .lt('used_count', 1)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();

  if (!inv) {
    res.status(404).json({ error: 'Invalid, expired, or already-used invitation code.' });
    return;
  }

  const coupleId = inv.couple_id as string;
  const { count } = await supabaseAdmin
    .from('couple_members')
    .select('id', { count: 'exact', head: true })
    .eq('couple_id', coupleId)
    .eq('status', 'active');

  if ((count ?? 0) >= 2) {
    res.status(403).json({ error: 'This couple space already has two active partners.' });
    return;
  }

  const { error: joinErr } = await supabaseAdmin.from('couple_members').upsert(
    {
      couple_id: coupleId,
      user_id: caller.id,
      role: 'partner',
      status: 'active',
      joined_at: new Date().toISOString(),
    },
    { onConflict: 'couple_id,user_id' }
  );

  if (joinErr) {
    res.status(403).json({ error: joinErr.message });
    return;
  }

  await supabaseAdmin
    .from('invitations')
    .update({ used_count: 1, used_by: caller.id, used_at: new Date().toISOString() })
    .eq('id', inv.id);

  await supabaseAdmin.from('user_presence').upsert({ user_id: caller.id, couple_id: coupleId, is_online: false });

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('display_name')
    .eq('id', caller.id)
    .maybeSingle();

  await supabaseAdmin.from('notifications').insert({
    couple_id: coupleId,
    recipient_id: inv.created_by,
    sender_id: caller.id,
    type: 'system',
    title: 'Your partner joined!',
    body: `${profile?.display_name || 'Your partner'} entered your private universe.`,
  });

  setSessionCookie(req, res, signSessionToken(caller.id));
  res.json({ couple_id: coupleId });
});

app.post('/api/supabase/pair/leave', requireCsrfHeader, async (req, res) => {
  if (!supabaseAdmin) {
    res.status(503).json({ error: 'Supabase service-role client is not configured on the server.' });
    return;
  }
  const caller = await verifySupabaseCaller(req);
  if (!caller) {
    res.status(401).json({ error: 'Valid Supabase authentication token required.' });
    return;
  }

  await supabaseAdmin
    .from('couple_members')
    .update({ status: 'left' })
    .eq('user_id', caller.id)
    .eq('status', 'active');

  await supabaseAdmin.from('user_presence').update({ couple_id: null }).eq('user_id', caller.id);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.post('/api/supabase/account/delete', requireCsrfHeader, async (req, res) => {
  if (!supabaseAdmin) {
    res.status(503).json({ error: 'Supabase service-role client is not configured on the server.' });
    return;
  }
  const caller = await verifySupabaseCaller(req);
  if (!caller) {
    res.status(401).json({ error: 'Valid Supabase authentication token required.' });
    return;
  }

  try {
    const storagePaths = new Set<string>();
    const collectPath = (raw: string | null | undefined) => {
      if (!raw || typeof raw !== 'string') return;
      let cleaned = raw.trim();
      const signMarker = '/storage/v1/object/sign/couple-media/';
      if (cleaned.includes(signMarker)) {
        cleaned = cleaned.split(signMarker)[1]?.split('?')[0] || '';
      }
      if (!cleaned || cleaned.startsWith('/src/') || cleaned.startsWith('http') || cleaned.includes('..')) return;
      storagePaths.add(cleaned);
    };

    const { data: profileRow } = await supabaseAdmin
      .from('profiles')
      .select('avatar_url')
      .eq('id', caller.id)
      .maybeSingle();
    collectPath(profileRow?.avatar_url);

    const { data: createdCouples } = await supabaseAdmin
      .from('couples')
      .select('id, created_by')
      .eq('created_by', caller.id);
    const { data: memberCouples } = await supabaseAdmin
      .from('couple_members')
      .select('couple_id')
      .eq('user_id', caller.id);

    const coupleIdSet = new Set<string>();
    for (const c of createdCouples || []) coupleIdSet.add(c.id);
    for (const m of memberCouples || []) coupleIdSet.add(m.couple_id);

    for (const cid of coupleIdSet) {
      const { data: coupleRow } = await supabaseAdmin
        .from('couples')
        .select('id, created_by')
        .eq('id', cid)
        .maybeSingle();

      const { data: otherActiveRows } = await supabaseAdmin
        .from('couple_members')
        .select('user_id')
        .eq('couple_id', cid)
        .eq('status', 'active')
        .neq('user_id', caller.id)
        .order('joined_at', { ascending: true })
        .limit(1);

      const otherActiveId = otherActiveRows?.[0]?.user_id;

      if (otherActiveId) {
        if (coupleRow?.created_by === caller.id) {
          await supabaseAdmin.from('couples').update({ created_by: otherActiveId }).eq('id', cid);
        }

        const { data: userMsgs } = await supabaseAdmin
          .from('messages')
          .select('media_path')
          .eq('couple_id', cid)
          .eq('sender_id', caller.id)
          .not('media_path', 'is', null);
        for (const m of userMsgs || []) collectPath(m.media_path);

        const { data: userPhotos } = await supabaseAdmin
          .from('couple_photos')
          .select('storage_path')
          .eq('couple_id', cid)
          .eq('uploaded_by', caller.id);
        for (const p of userPhotos || []) collectPath(p.storage_path);

        await supabaseAdmin.from('messages').delete().eq('couple_id', cid).eq('sender_id', caller.id);
        await supabaseAdmin.from('couple_photos').delete().eq('couple_id', cid).eq('uploaded_by', caller.id);
        await supabaseAdmin.from('love_letters').delete().eq('couple_id', cid).eq('author_id', caller.id);
        await supabaseAdmin.from('secret_notes').delete().eq('couple_id', cid).eq('author_id', caller.id);
        await supabaseAdmin.from('birthday_reminders').delete().eq('couple_id', cid).eq('created_by', caller.id);
        await supabaseAdmin.from('anniversary_events').delete().eq('couple_id', cid).eq('created_by', caller.id);
        await supabaseAdmin.from('todos').delete().eq('couple_id', cid).eq('created_by', caller.id);
        await supabaseAdmin.from('bucket_list').delete().eq('couple_id', cid).eq('created_by', caller.id);
        await supabaseAdmin.from('relationship_checkins').delete().eq('couple_id', cid).eq('user_id', caller.id);
        await supabaseAdmin.from('couple_moods').delete().eq('couple_id', cid).eq('user_id', caller.id);
        await supabaseAdmin.from('invitations').delete().eq('couple_id', cid).eq('created_by', caller.id);
        await supabaseAdmin
          .from('notifications')
          .delete()
          .eq('couple_id', cid)
          .or(`sender_id.eq.${caller.id},recipient_id.eq.${caller.id}`);
        await supabaseAdmin.from('couple_members').delete().eq('couple_id', cid).eq('user_id', caller.id);
      } else {
        const { data: allMsgs } = await supabaseAdmin
          .from('messages')
          .select('media_path')
          .eq('couple_id', cid)
          .not('media_path', 'is', null);
        for (const m of allMsgs || []) collectPath(m.media_path);

        const { data: allPhotos } = await supabaseAdmin
          .from('couple_photos')
          .select('storage_path')
          .eq('couple_id', cid);
        for (const p of allPhotos || []) collectPath(p.storage_path);

        const { data: listed } = await supabaseAdmin.storage.from('couple-media').list(cid, { limit: 1000 });
        for (const obj of listed || []) {
          if (obj.name) storagePaths.add(`${cid}/${obj.name}`);
        }

        await supabaseAdmin.from('couples').delete().eq('id', cid);
      }
    }

    const pathList = Array.from(storagePaths);
    for (let i = 0; i < pathList.length; i += 100) {
      const batch = pathList.slice(i, i + 100);
      if (batch.length > 0) {
        await supabaseAdmin.storage.from('couple-media').remove(batch);
      }
    }

    await supabaseAdmin
      .from('notifications')
      .delete()
      .or(`sender_id.eq.${caller.id},recipient_id.eq.${caller.id}`);
    await supabaseAdmin.from('message_reactions').delete().eq('user_id', caller.id);
    await supabaseAdmin.from('message_reads').delete().eq('user_id', caller.id);
    await supabaseAdmin.from('user_presence').delete().eq('user_id', caller.id);
    await supabaseAdmin.from('user_settings').delete().eq('user_id', caller.id);

    const { error: profDelErr } = await supabaseAdmin.from('profiles').delete().eq('id', caller.id);
    if (profDelErr) {
      res.status(500).json({ error: profDelErr.message });
      return;
    }

    const { error: authDelErr } = await supabaseAdmin.auth.admin.deleteUser(caller.id);
    if (authDelErr) {
      res.status(500).json({ error: authDelErr.message });
      return;
    }

    removeAllPushSubscriptionsForUser(caller.id);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to delete account permanently.' });
  }
});

app.post('/api/supabase/media/signed-url', requireCsrfHeader, async (req, res) => {
  if (!supabaseAdmin) {
    res.status(503).json({ error: 'Supabase service-role client is not configured on the server.' });
    return;
  }
  const caller = await verifySupabaseCaller(req);
  if (!caller) {
    res.status(401).json({ error: 'Valid Supabase authentication token required.' });
    return;
  }

  const storagePath = sanitizeText(req.body?.storage_path, 300);
  if (!storagePath || storagePath.includes('..')) {
    res.status(400).json({ error: 'Valid storage path is required.' });
    return;
  }

  const { data: membership } = await supabaseAdmin
    .from('couple_members')
    .select('couple_id')
    .eq('user_id', caller.id)
    .eq('status', 'active')
    .maybeSingle();

  if (!membership || !storagePath.startsWith(`${membership.couple_id}/`)) {
    res.status(403).json({ error: 'Access denied to this private media asset.' });
    return;
  }

  const { data, error } = await supabaseAdmin.storage.from('couple-media').createSignedUrl(storagePath, 3600);
  if (error || !data) {
    res.status(500).json({ error: error?.message || 'Unable to sign media URL.' });
    return;
  }
  res.json({ signed_url: data.signedUrl });
});

app.post('/api/supabase/affection', requireCsrfHeader, async (req, res) => {
  if (!supabaseAdmin) {
    res.status(503).json({ error: 'Supabase service-role client is not configured on the server.' });
    return;
  }
  const caller = await verifySupabaseCaller(req);
  if (!caller) {
    res.status(401).json({ error: 'Valid Supabase authentication token required.' });
    return;
  }

  const actionType = req.body?.type === 'miss_you' ? 'miss_you' : 'virtual_hug';
  const { data: membership } = await supabaseAdmin
    .from('couple_members')
    .select('couple_id')
    .eq('user_id', caller.id)
    .eq('status', 'active')
    .maybeSingle();

  if (!membership) {
    res.status(403).json({ error: 'Please create or join a couple space first.' });
    return;
  }

  const { data: partner } = await supabaseAdmin
    .from('couple_members')
    .select('user_id')
    .eq('couple_id', membership.couple_id)
    .neq('user_id', caller.id)
    .eq('status', 'active')
    .maybeSingle();

  if (!partner) {
    res.status(400).json({ error: 'Invite your partner first so they can receive your affection!' });
    return;
  }

  const { data: sender } = await supabaseAdmin
    .from('profiles')
    .select('display_name, nickname')
    .eq('id', caller.id)
    .maybeSingle();

  const senderLabel = sender?.nickname || sender?.display_name || 'Your partner';
  const title = actionType === 'virtual_hug' ? `${senderLabel} sent you a warm hug` : `${senderLabel} is missing you`;
  const body =
    actionType === 'virtual_hug'
      ? 'Wrapping you in a quiet, warm embrace across the distance.'
      : 'Just a gentle reminder that you are on their mind right now.';

  const { error } = await supabaseAdmin.from('notifications').insert({
    couple_id: membership.couple_id,
    recipient_id: partner.user_id,
    sender_id: caller.id,
    type: actionType,
    title,
    body,
  });

  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }
  void sendPushToUser(partner.user_id, {
    title,
    body,
    tag: `olu-${actionType}-${Date.now()}`,
  });
  res.status(201).json({ title, body });
});

// ============================================================================
// BACKGROUND WEB PUSH ROUTES (VAPID — Works for Local Server & Supabase)
// ============================================================================
async function resolvePushCaller(req: Request): Promise<
  | { mode: 'local'; userId: string; coupleId: string | null }
  | { mode: 'supabase'; userId: string; rlsClient: NonNullable<Awaited<ReturnType<typeof verifySupabaseBearerWithRls>>>['rlsClient'] }
  | null
> {
  const cookies = parseCookieHeader(req.headers.cookie);
  const localUid = verifySessionToken(cookies[SESSION_COOKIE_NAME]);
  if (localUid) {
    const exists = db.prepare(`SELECT id FROM profiles WHERE id = ?`).get(localUid);
    if (exists) {
      return { mode: 'local', userId: localUid, coupleId: getActiveCoupleIdForUser(localUid) };
    }
  }
  const supa = await verifySupabaseBearerWithRls(req);
  if (supa) {
    return { mode: 'supabase', userId: supa.user.id, rlsClient: supa.rlsClient };
  }
  return null;
}

app.get('/api/push/public-key', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ publicKey: getVapidPublicKey(), fingerprint: getVapidKeyFingerprint() });
});

app.post('/api/push/subscribe', requireCsrfHeader, async (req, res) => {
  const caller = await resolvePushCaller(req);
  if (!caller) {
    res.status(401).json({ error: 'Authentication required to enable background push.' });
    return;
  }

  const sub = req.body?.subscription as
    | { endpoint?: string; keys?: { p256dh?: string; auth?: string } }
    | undefined;
  const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
  const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
  const auth = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';

  if (!endpoint.startsWith('https://') || !p256dh || !auth) {
    res.status(400).json({ error: 'Invalid Web Push subscription payload.' });
    return;
  }

  let coupleId: string | null = caller.mode === 'local' ? caller.coupleId : null;
  if (caller.mode === 'supabase') {
    const { data: membership } = await caller.rlsClient
      .from('couple_members')
      .select('couple_id')
      .eq('user_id', caller.userId)
      .eq('status', 'active')
      .maybeSingle();
    coupleId = (membership?.couple_id as string) || null;
  }

  savePushSubscription({
    userId: caller.userId,
    coupleId,
    endpoint,
    p256dh,
    auth,
    userAgent: sanitizeText(req.headers['user-agent'], 200),
  });
  res.json({ ok: true });
});

app.post('/api/push/unsubscribe', requireCsrfHeader, async (req, res) => {
  const caller = await resolvePushCaller(req);
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : undefined;
  removePushSubscription(caller.userId, endpoint);
  res.json({ ok: true });
});

app.post('/api/push/notify-partner', requireCsrfHeader, async (req, res) => {
  const caller = await resolvePushCaller(req);
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const title = sanitizeText(req.body?.title, 160);
  const body = sanitizeText(req.body?.body, 300);
  const tag = sanitizeText(req.body?.tag, 80) || 'our-little-universe';
  if (!title) {
    res.status(400).json({ error: 'Notification title is required.' });
    return;
  }

  let partnerUserId: string | null = null;
  if (caller.mode === 'local') {
    if (!caller.coupleId) {
      res.status(403).json({ error: 'Couple space required.' });
      return;
    }
    const partner = db
      .prepare(`SELECT user_id FROM couple_members WHERE couple_id = ? AND user_id != ? AND status = 'active' LIMIT 1`)
      .get(caller.coupleId, caller.userId) as { user_id: string } | undefined;
    partnerUserId = partner?.user_id || null;
  } else {
    const { data: membership } = await caller.rlsClient
      .from('couple_members')
      .select('couple_id')
      .eq('user_id', caller.userId)
      .eq('status', 'active')
      .maybeSingle();
    if (!membership?.couple_id) {
      res.status(403).json({ error: 'Couple space required.' });
      return;
    }
    const { data: partnerRow } = await caller.rlsClient
      .from('couple_members')
      .select('user_id')
      .eq('couple_id', membership.couple_id)
      .neq('user_id', caller.userId)
      .eq('status', 'active')
      .maybeSingle();
    partnerUserId = (partnerRow?.user_id as string) || null;
  }

  if (!partnerUserId) {
    res.json({ ok: true, sent: 0 });
    return;
  }

  if (tag === 'olu-partner-online') {
    const last = lastOnlinePushAt.get(caller.userId) || 0;
    if (Date.now() - last < 45_000) {
      res.json({ ok: true, sent: 0, throttled: true });
      return;
    }
    lastOnlinePushAt.set(caller.userId, Date.now());
  }

  const result = await sendPushToUser(partnerUserId, { title, body, tag });
  res.json({ ok: true, ...result });
});

app.get('/api/push/status', async (req, res) => {
  const caller = await resolvePushCaller(req);
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json(getPushSubscriptionStats(caller.userId));
});

app.post('/api/push/test', requireCsrfHeader, async (req, res) => {
  const caller = await resolvePushCaller(req);
  if (!caller) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const title = sanitizeText(req.body?.title, 160) || 'Our Little Universe';
  const body = sanitizeText(req.body?.body, 300) || 'Background system notification test.';
  const delayMs = Math.min(5000, Math.max(0, Number(req.body?.delayMs) || 0));

  const stats = getPushSubscriptionStats(caller.userId);
  if (stats.subscriptionCount === 0) {
    res.status(404).json({ error: 'No background push subscription registered on this device yet.' });
    return;
  }

  if (delayMs > 0) {
    setTimeout(() => {
      void sendPushToUser(caller.userId, { title, body, tag: `olu-test-${Date.now()}` });
    }, delayMs);
    res.json({ ok: true, scheduled: true, ...stats });
    return;
  }

  const result = await sendPushToUser(caller.userId, { title, body, tag: `olu-test-${Date.now()}` });
  res.json({ ok: result.sent > 0, ...result, subscriptionCount: stats.subscriptionCount });
});

// ============================================================================
// HTTP + WEBSOCKET SERVER & VITE / STATIC SERVING
// ============================================================================
async function startServer(): Promise<void> {
  const isProd = process.env.NODE_ENV === 'production';

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.get('/manifest.json', (_req, res) => {
    const manifestPath = (
      isProd
        ? [path.resolve(process.cwd(), 'dist', 'manifest.json'), path.resolve(process.cwd(), 'public', 'manifest.json')]
        : [path.resolve(process.cwd(), 'public', 'manifest.json'), path.resolve(process.cwd(), 'dist', 'manifest.json')]
    ).find((p) => fs.existsSync(p));
    res.setHeader('Cache-Control', 'no-cache');
    res.type('application/manifest+json; charset=utf-8');
    if (manifestPath) {
      res.sendFile(manifestPath);
      return;
    }
    res.status(404).end();
  });

  app.get('/sw.js', (_req, res) => {
    const swPath = (
      isProd
        ? [path.resolve(process.cwd(), 'dist', 'sw.js'), path.resolve(process.cwd(), 'public', 'sw.js')]
        : [path.resolve(process.cwd(), 'public', 'sw.js'), path.resolve(process.cwd(), 'dist', 'sw.js')]
    ).find((p) => fs.existsSync(p));
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Service-Worker-Allowed', '/');
    res.type('application/javascript; charset=utf-8');
    if (swPath) {
      res.sendFile(swPath);
      return;
    }
    res.status(404).end();
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexPath = path.resolve(distDir, 'index.html');
    const assetsPrefix = path.resolve(distDir, 'assets') + path.sep;

    let cachedHtml: Buffer | null = null;
    let cachedHtmlGzip: Buffer | null = null;
    if (fs.existsSync(indexPath)) {
      try {
        const rawHtml = fs.readFileSync(indexPath, 'utf8');
        const configScript = `<script>window.__OLU_CONFIG__=${JSON.stringify(getPublicClientConfig())};</script>`;
        const injectedHtml = rawHtml.includes('</head>')
          ? rawHtml.replace('</head>', `  ${configScript}\n  </head>`)
          : `${configScript}\n${rawHtml}`;
        cachedHtml = Buffer.from(injectedHtml, 'utf8');
        cachedHtmlGzip = zlib.gzipSync(cachedHtml);
      } catch {
        cachedHtml = null;
        cachedHtmlGzip = null;
      }
    }

    app.use(
      express.static(distDir, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.startsWith(assetsPrefix)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (
            filePath.endsWith('sw.js') ||
            filePath.endsWith('manifest.json') ||
            filePath.endsWith('.html')
          ) {
            res.setHeader('Cache-Control', 'no-cache');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=86400');
          }
        },
      })
    );

    app.get('*', (req, res) => {
      if (cachedHtml) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Vary', 'Accept-Encoding');
        const acceptEncoding = String(req.headers['accept-encoding'] || '');
        if (cachedHtmlGzip && acceptEncoding.includes('gzip')) {
          res.setHeader('Content-Encoding', 'gzip');
          res.type('html').send(cachedHtmlGzip);
          return;
        }
        res.type('html').send(cachedHtml);
        return;
      }
      res.sendFile(indexPath);
    });
  }

  // Global JSON error handler so malformed JSON / multer errors never return HTML error pages.
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    if (err instanceof multer.MulterError) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Image must be smaller than 8 MB.' : err.message;
      res.status(400).json({ error: msg });
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    if (req.path.startsWith('/api/')) {
      const message = err instanceof Error ? err.message : 'Internal server error.';
      const status = message.includes('images are allowed') ? 400 : 500;
      res.status(status).json({ error: status === 400 ? message : 'Internal server error.' });
      return;
    }
    res.status(500).type('text/plain').send('Internal Server Error');
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const urlPath = request.url?.split('?')[0];
    if (urlPath !== '/ws') {
      // Allow Vite or other non-app upgrade paths to be ignored cleanly
      return;
    }

    const cookies = parseCookieHeader(request.headers.cookie);
    const userId = verifySessionToken(cookies[SESSION_COOKIE_NAME]);
    if (!userId) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, userId);
    });
  });

  const markUserOfflineIfInactive = (coupleId: string, userId: string, nowMs = Date.now()) => {
    if (hasActiveVisibleSocket(coupleId, userId, nowMs)) return;
    db.prepare(
      `UPDATE user_presence SET is_online = 0, last_seen_at = datetime('now'), updated_at = datetime('now') WHERE user_id = ?`
    ).run(userId);
    broadcastToCouple(coupleId, 'sync:presence', {
      userId,
      isOnline: false,
      onlineTogether: getActiveOnlineCount(coupleId, nowMs) >= 2,
    });
  };

  // Sweep stale foreground heartbeats every 15s so frozen/suspended background phones flip offline automatically.
  const presenceSweepTimer = setInterval(() => {
    const nowMs = Date.now();
    for (const [uid, st] of activePresenceState.entries()) {
      if (nowMs - st.lastActiveAt > PRESENCE_STALE_MS) {
        activePresenceState.delete(uid);
        markUserOfflineIfInactive(st.coupleId, uid, nowMs);
      }
    }
    for (const [uid, ts] of lastOnlinePushAt.entries()) {
      if (nowMs - ts > 5 * 60_000) lastOnlinePushAt.delete(uid);
    }
    for (const [coupleId, coupleMap] of wsClientsByCouple.entries()) {
      for (const [uid, userSet] of coupleMap.entries()) {
        let hadExpiredActive = false;
        for (const sock of userSet) {
          const meta = wsUserMap.get(sock);
          if (meta && meta.isActive && nowMs - meta.lastHeartbeatAt > PRESENCE_STALE_MS) {
            meta.isActive = false;
            hadExpiredActive = true;
          }
        }
        if (hadExpiredActive) {
          markUserOfflineIfInactive(coupleId, uid, nowMs);
        }
      }
    }
  }, 15_000);
  presenceSweepTimer.unref();

  wss.on('connection', (ws: WebSocket, userId: string) => {
    const coupleId = getActiveCoupleIdForUser(userId);
    // Do NOT mark the user online simply because a socket opened (e.g., background tab or push wakeup).
    // Only mark online after the client explicitly reports active foreground visibility.
    wsUserMap.set(ws, { userId, coupleId, isActive: false, lastHeartbeatAt: Date.now() });

    if (coupleId) {
      let coupleMap = wsClientsByCouple.get(coupleId);
      if (!coupleMap) {
        coupleMap = new Map();
        wsClientsByCouple.set(coupleId, coupleMap);
      }
      let userSet = coupleMap.get(userId);
      if (!userSet) {
        userSet = new Set();
        coupleMap.set(userId, userSet);
      }
      userSet.add(ws);
    }

    ws.on('message', (raw) => {
      try {
        const meta = wsUserMap.get(ws);
        if (!meta?.coupleId) return;
        const msg = JSON.parse(raw.toString()) as { event?: string; payload?: Record<string, unknown> };
        if (msg.event === 'presence') {
          const active = Boolean(msg.payload?.active);
          const page = typeof msg.payload?.page === 'string' ? sanitizeText(msg.payload.page, 40) : undefined;
          meta.isActive = active;
          meta.lastHeartbeatAt = Date.now();
          setUserActivePresence(meta.userId, meta.coupleId, active, page);
        } else if (msg.event === 'typing') {
          if (!meta.isActive) return;
          broadcastToCouple(
            meta.coupleId,
            'typing',
            { userId: meta.userId, isTyping: Boolean(msg.payload?.isTyping) },
            meta.userId
          );
        } else if (msg.event === 'page') {
          if (!meta.isActive) return;
          const page = sanitizeText(msg.payload?.page, 40) || 'dashboard';
          meta.lastHeartbeatAt = Date.now();
          db.prepare(`UPDATE user_presence SET current_page = ?, updated_at = datetime('now') WHERE user_id = ?`).run(
            page,
            meta.userId
          );
          broadcastToCouple(meta.coupleId, 'sync:presence', { userId: meta.userId, page }, meta.userId);
        }
      } catch {
        // ignore malformed client frames
      }
    });

    ws.on('close', () => {
      const meta = wsUserMap.get(ws);
      if (!meta?.coupleId) return;
      const wasActive = meta.isActive;
      meta.isActive = false;
      const coupleMap = wsClientsByCouple.get(meta.coupleId);
      if (!coupleMap) return;
      const userSet = coupleMap.get(meta.userId);
      if (userSet) {
        userSet.delete(ws);
        if (userSet.size === 0) coupleMap.delete(meta.userId);
      }
      if (coupleMap.size === 0) wsClientsByCouple.delete(meta.coupleId);
      if (wasActive) {
        activePresenceState.delete(meta.userId);
        markUserOfflineIfInactive(meta.coupleId, meta.userId);
      }
    });
  });

  const PORT = isProd ? Number(process.env.PORT || 3000) : 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Our Little Universe listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup error:', err);
  process.exit(1);
});
