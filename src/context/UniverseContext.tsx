import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { formatTemplate } from '../i18n';
import { api } from '../lib/api';
import {
  getNotificationPermission,
  registerNotificationServiceWorker,
  requestSystemNotificationPermission,
  showSystemNotification,
  syncWebPushSubscription,
  type SystemNotificationPermission,
} from '../lib/notifications';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { useLanguage } from './LanguageContext';
import type {
  AppNotification,
  AppRoute,
  CoupleMember,
  CoupleSpace,
  SessionBundle,
  ThemePreset,
  UserPresence,
  UserProfile,
  UserSettings,
} from '../types/app';

interface ToastItem {
  id: string;
  title: string;
  body?: string;
  tone?: 'rose' | 'neutral' | 'error';
}

interface UniverseContextValue {
  loading: boolean;
  backendMode: 'supabase' | 'local-server';
  user: UserProfile | null;
  couple: CoupleSpace | null;
  members: CoupleMember[];
  partner: CoupleMember | null;
  settings: UserSettings | null;
  route: AppRoute;
  navigate: (next: AppRoute) => void;
  refreshSession: () => Promise<void>;
  setSessionBundle: (bundle: SessionBundle) => void;
  presence: UserPresence[];
  partnerOnline: boolean;
  onlineTogether: boolean;
  partnerTyping: boolean;
  sendTyping: (isTyping: boolean) => void;
  notifications: AppNotification[];
  unreadNotifications: number;
  markNotificationsRead: () => Promise<void>;
  systemNotifPermission: SystemNotificationPermission;
  enableSystemNotifications: () => Promise<SystemNotificationPermission>;
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
  applyThemeLocally: (theme: ThemePreset, dark: boolean) => void;
  syncVersion: Record<string, number>;
  bumpSync: (key: string) => void;
}

const UniverseContext = createContext<UniverseContextValue | null>(null);

const PUBLIC_ROUTES: AppRoute[] = ['welcome', 'register', 'login'];
const PAIRING_ROUTES: AppRoute[] = ['create-space', 'join-space'];

export function UniverseProvider({ children }: { children: React.ReactNode }) {
  const { t } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [backendMode, setBackendMode] = useState<'supabase' | 'local-server'>(
    isSupabaseConfigured ? 'supabase' : 'local-server'
  );
  const [user, setUser] = useState<UserProfile | null>(null);
  const [couple, setCouple] = useState<CoupleSpace | null>(null);
  const [members, setMembers] = useState<CoupleMember[]>([]);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [route, setRoute] = useState<AppRoute>('welcome');

  const [presence, setPresence] = useState<UserPresence[]>([]);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [syncVersion, setSyncVersion] = useState<Record<string, number>>({});
  const [systemNotifPermission, setSystemNotifPermission] = useState<SystemNotificationPermission>(() =>
    getNotificationPermission()
  );

  const wsRef = useRef<WebSocket | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const prevOnlineTogetherRef = useRef<boolean>(false);
  const settingsRef = useRef<UserSettings | null>(settings);
  const seenNotificationIdsRef = useRef<Set<string> | null>(null);
  const lastOnlineSystemNotifyAtRef = useRef<number>(0);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    const current = getNotificationPermission();
    setSystemNotifPermission(current);
    if (current === 'granted') {
      void registerNotificationServiceWorker();
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    if (systemNotifPermission === 'granted' && settings?.notifications_enabled !== false) {
      void syncWebPushSubscription();
    }
  }, [settings?.notifications_enabled, systemNotifPermission, user]);

  const fireSystemAlert = useCallback((payload: { title: string; body?: string; tag?: string }) => {
    if (settingsRef.current?.notifications_enabled === false) return;
    if (getNotificationPermission() !== 'granted') return;
    void showSystemNotification(payload);
  }, []);

  const enableSystemNotifications = useCallback(async () => {
    const perm = await requestSystemNotificationPermission();
    setSystemNotifPermission(perm);
    if (perm === 'granted') {
      await syncWebPushSubscription();
    }
    return perm;
  }, []);

  const pushToast = useCallback((toast: Omit<ToastItem, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const bumpSync = useCallback((key: string) => {
    setSyncVersion((prev) => ({ ...prev, [key]: (prev[key] ?? 0) + 1 }));
  }, []);

  const applyThemeLocally = useCallback((theme: ThemePreset, dark: boolean) => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    if (dark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, []);

  const setSessionBundle = useCallback(
    (bundle: SessionBundle) => {
      setBackendMode(bundle.backendMode);
      setUser(bundle.user);
      setCouple(bundle.couple);
      setMembers(bundle.members || []);
      setSettings(bundle.settings);

      const theme = bundle.settings?.theme_preset || bundle.couple?.theme_preset || 'blush-cream';
      const dark = Boolean(bundle.settings?.dark_mode);
      applyThemeLocally(theme, dark);

      setRoute((current) => {
        if (!bundle.user) {
          return PUBLIC_ROUTES.includes(current) ? current : 'welcome';
        }
        if (!bundle.couple) {
          return PAIRING_ROUTES.includes(current) || current === 'settings' ? current : 'create-space';
        }
        if (PUBLIC_ROUTES.includes(current) || PAIRING_ROUTES.includes(current)) {
          return 'dashboard';
        }
        return current;
      });
    },
    [applyThemeLocally]
  );

  const refreshSession = useCallback(async () => {
    const startTime = Date.now();
    try {
      const bundle = await api.getSession();
      setSessionBundle(bundle);
    } catch {
      setUser(null);
      setCouple(null);
      setMembers([]);
    } finally {
      const elapsed = Date.now() - startTime;
      const remaining = Math.max(0, 3000 - elapsed);
      if (remaining > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, remaining));
      }
      setLoading(false);
    }
  }, [setSessionBundle]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const partner = useMemo(() => {
    if (!user) return null;
    return members.find((m) => m.user_id !== user.id) || null;
  }, [members, user]);

  const loadPresenceAndNotifications = useCallback(async () => {
    if (!user || !couple) return;
    try {
      const [pres, notifs] = await Promise.all([api.getPresence(), api.getNotifications()]);
      setPresence(pres);
      setNotifications(notifs);

      if (seenNotificationIdsRef.current === null) {
        seenNotificationIdsRef.current = new Set(notifs.map((n) => n.id));
      } else {
        for (const item of notifs) {
          if (!seenNotificationIdsRef.current.has(item.id)) {
            seenNotificationIdsRef.current.add(item.id);
            if (!item.is_read) {
              pushToast({ title: item.title, body: item.body, tone: 'rose' });
              fireSystemAlert({
                title: item.title,
                body: item.body,
                tag: `olu-${item.type}-${item.id}`,
              });
            }
          }
        }
      }
    } catch {
      // silent
    }
  }, [couple, fireSystemAlert, pushToast, user]);

  useEffect(() => {
    void loadPresenceAndNotifications();
  }, [loadPresenceAndNotifications]);

  useEffect(() => {
    if (!user || !couple) {
      seenNotificationIdsRef.current = null;
      return;
    }
    if (isSupabaseConfigured && partner) {
      const senderLabel = user.nickname || user.display_name || 'Your partner';
      void api.notifyPartnerPush({
        title: `${senderLabel} is online right now`,
        body: 'Tap to open Our Little Universe together.',
        tag: 'olu-partner-online',
      });
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadPresenceAndNotifications();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    const timer = window.setInterval(() => {
      void loadPresenceAndNotifications();
    }, 20000);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(timer);
    };
  }, [couple, loadPresenceAndNotifications, partner, user]);

  // Real-Time Transport: Supabase Realtime OR Local WebSocket
  useEffect(() => {
    if (!user || !couple) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    if (isSupabaseConfigured && supabase) {
      const client = supabase;
      const channel = client
        .channel(`couple-${couple.id}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'messages', filter: `couple_id=eq.${couple.id}` },
          () => bumpSync('messages')
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'message_reactions', filter: `couple_id=eq.${couple.id}` },
          () => bumpSync('messages')
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'message_reads', filter: `couple_id=eq.${couple.id}` },
          () => bumpSync('messages')
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'couple_moods', filter: `couple_id=eq.${couple.id}` },
          () => bumpSync('moods')
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'todos', filter: `couple_id=eq.${couple.id}` },
          () => bumpSync('todos')
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'couple_photos', filter: `couple_id=eq.${couple.id}` },
          () => bumpSync('photos')
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'love_letters', filter: `couple_id=eq.${couple.id}` },
          () => bumpSync('letters')
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'secret_notes', filter: `couple_id=eq.${couple.id}` },
          () => bumpSync('notes')
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'anniversary_events', filter: `couple_id=eq.${couple.id}` },
          () => bumpSync('events')
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'birthday_reminders', filter: `couple_id=eq.${couple.id}` },
          () => bumpSync('birthdays')
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'bucket_list', filter: `couple_id=eq.${couple.id}` },
          () => bumpSync('bucket')
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'relationship_checkins', filter: `couple_id=eq.${couple.id}` },
          () => bumpSync('checkins')
        )
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${user.id}` },
          (payload) => {
            const row = payload.new as AppNotification;
            if (row?.id) {
              if (!seenNotificationIdsRef.current) seenNotificationIdsRef.current = new Set();
              seenNotificationIdsRef.current.add(row.id);
            }
            pushToast({ title: row.title, body: row.body, tone: 'rose' });
            fireSystemAlert({
              title: row.title,
              body: row.body,
              tag: `olu-${row.type}-${row.id}`,
            });
            void loadPresenceAndNotifications();
          }
        )
        .on('broadcast', { event: 'typing' }, (payload) => {
          const data = payload.payload as { userId?: string; isTyping?: boolean };
          if (data.userId && data.userId !== user.id) {
            setPartnerTyping(Boolean(data.isTyping));
          }
        })
        .on('presence', { event: 'sync' }, () => {
          const state = channel.presenceState();
          const activeIds = new Set<string>();
          Object.values(state).forEach((arr) => {
            (arr as Array<{ user_id?: string }>).forEach((entry) => {
              if (entry.user_id) activeIds.add(entry.user_id);
            });
          });
          setPresence(
            members.map((m) => ({
              user_id: m.user_id,
              couple_id: couple.id,
              is_online: activeIds.has(m.user_id),
              last_seen_at: new Date().toISOString(),
              current_page: 'dashboard',
            }))
          );
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            await channel.track({ user_id: user.id });
          }
        });

      return () => {
        void client.removeChannel(channel);
      };
    }

    // Local WebSocket server mode
    let disposed = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data as string) as {
            event: string;
            payload?: Record<string, unknown>;
          };
          if (msg.event === 'typing') {
            setPartnerTyping(Boolean(msg.payload?.isTyping));
            if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
            if (msg.payload?.isTyping) {
              typingTimerRef.current = window.setTimeout(() => setPartnerTyping(false), 3200);
            }
          } else if (msg.event === 'sync:presence') {
            void loadPresenceAndNotifications();
          } else if (msg.event === 'sync:couple') {
            void refreshSession();
          } else if (msg.event === 'sync:notifications') {
            if (msg.payload?.id) {
              if (!seenNotificationIdsRef.current) seenNotificationIdsRef.current = new Set();
              seenNotificationIdsRef.current.add(String(msg.payload.id));
            }
            if (msg.payload?.title) {
              const title = String(msg.payload.title);
              const body = msg.payload.body ? String(msg.payload.body) : undefined;
              pushToast({
                title,
                body,
                tone: 'rose',
              });
              fireSystemAlert({
                title,
                body,
                tag: `olu-${String(msg.payload.type || 'notif')}-${String(msg.payload.id || Date.now())}`,
              });
            }
            void loadPresenceAndNotifications();
          } else if (msg.event.startsWith('sync:')) {
            bumpSync(msg.event.replace('sync:', ''));
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        if (!disposed) {
          reconnectTimer = window.setTimeout(connect, 2200);
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [bumpSync, couple, fireSystemAlert, loadPresenceAndNotifications, members, pushToast, refreshSession, user]);

  const partnerOnline = useMemo(() => {
    if (!partner) return false;
    return presence.some((p) => p.user_id === partner.user_id && p.is_online);
  }, [partner, presence]);

  const onlineTogether = Boolean(user && partner && partnerOnline);

  useEffect(() => {
    if (onlineTogether && !prevOnlineTogetherRef.current && partner) {
      const name = partner.nickname || partner.profile?.nickname || partner.profile?.display_name || t.common.yourPartner;
      const title = formatTemplate(t.shell.onlineTogetherToastTitle, { name });
      const body = t.shell.onlineTogetherToastBody;
      pushToast({
        title,
        body,
        tone: 'rose',
      });
      if (Date.now() - lastOnlineSystemNotifyAtRef.current > 45_000) {
        lastOnlineSystemNotifyAtRef.current = Date.now();
        fireSystemAlert({
          title,
          body,
          tag: 'olu-partner-online',
        });
      }
    }
    prevOnlineTogetherRef.current = onlineTogether;
  }, [
    fireSystemAlert,
    onlineTogether,
    partner,
    pushToast,
    t.common.yourPartner,
    t.shell.onlineTogetherToastBody,
    t.shell.onlineTogetherToastTitle,
  ]);

  const sendTyping = useCallback(
    (isTyping: boolean) => {
      if (isSupabaseConfigured && supabase && couple && user) {
        void supabase.channel(`couple-${couple.id}`).send({
          type: 'broadcast',
          event: 'typing',
          payload: { userId: user.id, isTyping },
        });
        return;
      }
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ event: 'typing', payload: { isTyping } }));
      }
    },
    [couple, user]
  );

  const navigate = useCallback(
    (next: AppRoute) => {
      setRoute(next);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ event: 'page', payload: { page: next } }));
      }
    },
    []
  );

  const markNotificationsRead = useCallback(async () => {
    await api.markNotificationsRead();
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
  }, []);

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.is_read).length,
    [notifications]
  );

  const value: UniverseContextValue = {
    loading,
    backendMode,
    user,
    couple,
    members,
    partner,
    settings,
    route,
    navigate,
    refreshSession,
    setSessionBundle,
    presence,
    partnerOnline,
    onlineTogether,
    partnerTyping,
    sendTyping,
    notifications,
    unreadNotifications,
    markNotificationsRead,
    systemNotifPermission,
    enableSystemNotifications,
    pushToast,
    applyThemeLocally,
    syncVersion,
    bumpSync,
  };

  return (
    <UniverseContext.Provider value={value}>
      {children}
      {/* Floating Real-Time Toast Stack */}
      <div
        aria-live="polite"
        className="fixed top-safe-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto rounded-2xl border px-4 py-3 shadow-lg transition-all duration-200 ${
              t.tone === 'error'
                ? 'bg-[var(--bg-surface)] border-rose-400 text-[var(--text-primary)]'
                : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-primary)]'
            }`}
          >
            <p className="text-sm font-semibold">{t.title}</p>
            {t.body && <p className="text-xs text-[var(--text-secondary)] mt-0.5">{t.body}</p>}
          </div>
        ))}
      </div>
    </UniverseContext.Provider>
  );
}

export function useUniverse() {
  const ctx = useContext(UniverseContext);
  if (!ctx) throw new Error('useUniverse must be used inside UniverseProvider');
  return ctx;
}
