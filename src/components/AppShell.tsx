import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  CalendarDays,
  CheckSquare,
  Compass,
  Heart,
  Home,
  Image as ImageIcon,
  Lock,
  Mail,
  MessageCircleHeart,
  MoreHorizontal,
  Settings,
  Sparkles,
  Sun,
  Moon,
  Trash2,
  X,
  Cake,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useUniverse } from '../context/UniverseContext';
import { formatDateTimeLocalized, formatTemplate } from '../i18n';
import { api } from '../lib/api';
import { ENABLE_PRIVATE_CHAT } from '../lib/features';
import { isIosBrowser, isStandalonePwa } from '../lib/notifications';
import type { AppRoute } from '../types/app';
import { LanguageSwitcher } from './LanguageSwitcher';

interface NavItem {
  route: AppRoute;
  label: string;
  shortLabel?: string;
  icon: React.ComponentType<{ className?: string }>;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { language, t } = useLanguage();
  const {
    user,
    couple,
    partner,
    partnerOnline,
    onlineTogether,
    route,
    navigate,
    settings,
    setSessionBundle,
    applyThemeLocally,
    unreadNotifications,
    notifications,
    markNotificationsRead,
    deleteNotification,
    clearNotifications,
    systemNotifPermission,
    enableSystemNotifications,
    pushToast,
  } = useUniverse();

  const [moreOpen, setMoreOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [sendingAffection, setSendingAffection] = useState(false);
  const [clearingNotifs, setClearingNotifs] = useState(false);
  const [navVisible, setNavVisible] = useState(true);
  const lastScrollYRef = useRef(0);
  const accumDeltaRef = useRef(0);
  const lastToggleAtRef = useRef(0);
  const navVisibleRef = useRef(true);

  useEffect(() => {
    navVisibleRef.current = navVisible;
  }, [navVisible]);

  useEffect(() => {
    setNavVisible(true);
    navVisibleRef.current = true;
    accumDeltaRef.current = 0;
    lastScrollYRef.current = typeof window !== 'undefined' ? Math.max(0, window.scrollY) : 0;
  }, [route, moreOpen, notifOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let ticking = false;

    const updateNavVisibility = () => {
      ticking = false;
      if (moreOpen || notifOpen) {
        if (!navVisibleRef.current) setNavVisible(true);
        return;
      }

      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const currentY = Math.max(0, Math.min(maxScroll, window.scrollY));
      const delta = currentY - lastScrollYRef.current;
      lastScrollYRef.current = currentY;

      if (currentY <= 24) {
        accumDeltaRef.current = 0;
        if (!navVisibleRef.current) {
          lastToggleAtRef.current = Date.now();
          setNavVisible(true);
        }
        return;
      }

      if (delta === 0) return;
      // Ignore iOS bottom overscroll bounce
      if (maxScroll > 0 && currentY >= maxScroll - 16 && delta < 0) return;

      // Accumulate distance only while scrolling in the same direction
      if (
        (delta > 0 && accumDeltaRef.current < 0) ||
        (delta < 0 && accumDeltaRef.current > 0)
      ) {
        accumDeltaRef.current = delta;
      } else {
        accumDeltaRef.current += delta;
      }

      const now = Date.now();
      if (now - lastToggleAtRef.current < 280) return;

      if (navVisibleRef.current && accumDeltaRef.current >= 24 && currentY > 72) {
        accumDeltaRef.current = 0;
        lastToggleAtRef.current = now;
        setNavVisible(false);
      } else if (!navVisibleRef.current && accumDeltaRef.current <= -18) {
        accumDeltaRef.current = 0;
        lastToggleAtRef.current = now;
        setNavVisible(true);
      }
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(updateNavVisibility);
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [moreOpen, notifOpen]);

  const primaryNav: NavItem[] = [
    { route: 'dashboard', label: t.nav.home, icon: Home },
    ...(ENABLE_PRIVATE_CHAT
      ? [{ route: 'chat' as AppRoute, label: t.nav.privateChat, shortLabel: t.nav.chatShort, icon: MessageCircleHeart }]
      : []),
    { route: 'memories', label: t.nav.memories, icon: ImageIcon },
    { route: 'letters', label: t.nav.loveLetters, shortLabel: t.nav.lettersShort, icon: Mail },
    { route: 'calendar', label: t.nav.calendar, icon: CalendarDays },
  ];

  const secondaryNav: NavItem[] = [
    { route: 'notes', label: t.nav.secretNotes, icon: Lock },
    { route: 'milestones', label: t.nav.milestones, icon: Cake },
    { route: 'todos', label: t.nav.sharedTodos, icon: CheckSquare },
    { route: 'bucket-list', label: t.nav.bucketList, icon: Compass },
    { route: 'check-in', label: t.nav.checkIn, icon: Sparkles },
    { route: 'settings', label: t.nav.settings, icon: Settings },
  ];

  const allNav = [...primaryNav, ...secondaryNav];

  const toggleDark = async () => {
    if (!settings) return;
    const nextDark = !settings.dark_mode;
    applyThemeLocally(settings.theme_preset, nextDark);
    try {
      const updated = await api.updateSettings({
        theme_preset: settings.theme_preset,
        dark_mode: nextDark,
        notifications_enabled: settings.notifications_enabled,
        sound_enabled: settings.sound_enabled,
      });
      setSessionBundle(updated);
    } catch {
      // revert silently if offline
    }
  };

  const handleQuickHug = async () => {
    if (sendingAffection) return;
    setSendingAffection(true);
    try {
      await api.sendAffection('virtual_hug');
      pushToast({
        title: t.shell.virtualHugSentTitle,
        body: partner
          ? formatTemplate(t.shell.virtualHugSentBody, {
              name: partner.nickname || partner.profile?.display_name || t.common.partner,
            })
          : t.shell.virtualHugSavedBody,
        tone: 'rose',
      });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.shell.couldNotSendHug, tone: 'error' });
    } finally {
      setSendingAffection(false);
    }
  };

  const currentNav = allNav.find((n) => n.route === route);
  const partnerName = partner?.nickname || partner?.profile?.nickname || partner?.profile?.display_name;

  return (
    <div className="min-h-dvh flex flex-col lg:flex-row text-[var(--text-primary)]">
      {/* Desktop Floating iOS 27 Liquid Glass Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-4 lg:left-4 rounded-[30px] glass-surface overflow-hidden z-20">
        <div className="px-5 pt-6 pb-4 border-b border-[var(--border-subtle-line)]">
          <button
            onClick={() => navigate('dashboard')}
            className="text-left w-full group focus-visible:outline-none"
          >
            <span className="font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)] block truncate">
              {couple?.name || t.common.appName}
            </span>
          </button>
          <div className="mt-2 flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            {partner ? (
              <>
                <span
                  className={`inline-block w-2 h-2 rounded-full ${
                    partnerOnline ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.65)]' : 'bg-[var(--text-muted)]'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">
                  {partnerName} · {partnerOnline ? t.shell.onlineNow : t.shell.away}
                </span>
              </>
            ) : (
              <span>{t.shell.waitingInvite}</span>
            )}
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label={t.nav.workspaceNav}>
          {allNav.map((item) => {
            const Icon = item.icon;
            const active = route === item.route;
            return (
              <button
                key={item.route}
                onClick={() => navigate(item.route)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium transition-all whitespace-nowrap shrink-0 ${
                  active
                    ? 'glass-soft text-[var(--accent-primary)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:bg-white/35 dark:hover:bg-white/10 hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[var(--border-subtle-line)] space-y-2.5">
          <button
            onClick={handleQuickHug}
            disabled={sendingAffection}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-2xl glass-accent text-sm font-semibold whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <Heart className="w-4 h-4 shrink-0" />
            <span>{t.shell.sendVirtualHug}</span>
          </button>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              onClick={toggleDark}
              className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:bg-white/35 dark:hover:bg-white/10 hover:text-[var(--text-primary)] transition-colors truncate"
              aria-label={t.shell.toggleDarkMode}
            >
              {settings?.dark_mode ? <Sun className="w-4 h-4 shrink-0" /> : <Moon className="w-4 h-4 shrink-0" />}
              <span className="truncate">{settings?.dark_mode ? t.shell.lightMode : t.shell.darkMode}</span>
            </button>

            <button
              onClick={() => {
                setNotifOpen((v) => !v);
                if (!notifOpen && unreadNotifications > 0) void markNotificationsRead();
              }}
              className="relative p-2 rounded-xl text-[var(--text-secondary)] hover:bg-white/35 dark:hover:bg-white/10 hover:text-[var(--text-primary)] transition-colors shrink-0"
              aria-label={t.shell.notifications}
            >
              <Bell className="w-4 h-4" />
              {unreadNotifications > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[var(--accent-primary)]" />
              )}
            </button>
          </div>

          <div className="flex justify-center pt-0.5">
            <LanguageSwitcher />
          </div>
        </div>
      </aside>

      {/* Mobile Compact Translucent Glass Top Bar (52px + safe-area-inset-top) */}
      <header className="lg:hidden sticky top-0 z-30 pt-safe glass-bar border-b">
        <div className="h-[52px] px-4 flex items-center justify-between gap-2">
          <button
            onClick={() => navigate('dashboard')}
            className="flex items-center gap-2 min-w-0 min-h-[44px]"
          >
            <span className="font-display text-lg sm:text-xl font-semibold truncate text-[var(--text-primary)]">
              {currentNav?.label || couple?.name || t.common.appName}
            </span>
          </button>
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={toggleDark}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-2xl text-[var(--text-secondary)] hover:bg-white/30 dark:hover:bg-white/10 transition-colors"
              aria-label={t.shell.toggleDarkMode}
            >
              {settings?.dark_mode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
            <button
              onClick={() => {
                setNotifOpen((v) => !v);
                if (!notifOpen && unreadNotifications > 0) void markNotificationsRead();
              }}
              className="relative min-w-[40px] min-h-[40px] flex items-center justify-center rounded-2xl text-[var(--text-secondary)] hover:bg-white/30 dark:hover:bg-white/10 transition-colors"
              aria-label={t.shell.notifications}
            >
              <Bell className="w-5 h-5" />
              {unreadNotifications > 0 && (
                <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[var(--accent-primary)] shadow-[0_0_8px_var(--accent-primary)]" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Frosted Glass Notification Drawer */}
      {notifOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/25 backdrop-blur-sm" onClick={() => setNotifOpen(false)}>
          <div
            className="w-full max-w-sm glass-drawer h-full border-l px-5 pt-safe-5 pb-safe overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-[var(--border-subtle-line)]">
              <h2 className="font-display text-2xl font-semibold truncate">{t.shell.momentsAlerts}</h2>
              <div className="flex items-center gap-1.5 shrink-0">
                {notifications.length > 0 && (
                  <button
                    type="button"
                    disabled={clearingNotifs}
                    onClick={async () => {
                      setClearingNotifs(true);
                      try {
                        await clearNotifications();
                        pushToast({ title: t.shell.notificationsClearedToast, tone: 'rose' });
                      } catch (err) {
                        pushToast({
                          title: err instanceof Error ? err.message : t.shell.clearNotificationsError,
                          tone: 'error',
                        });
                      } finally {
                        setClearingNotifs(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-2xl glass-subtle text-xs font-medium text-[var(--text-secondary)] hover:text-rose-600 dark:hover:text-rose-300 transition-colors disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t.shell.clearAllNotifications}</span>
                  </button>
                )}
                <button
                  onClick={() => setNotifOpen(false)}
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-2xl glass-subtle"
                  aria-label={t.shell.closeNotifications}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="mt-4 space-y-3">
              {((systemNotifPermission !== 'granted' && systemNotifPermission !== 'unsupported') ||
                (isIosBrowser() && !isStandalonePwa())) && (
                <div className="rounded-2xl glass-soft p-3.5 space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <Bell className="w-4 h-4 text-[var(--accent-primary)] mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        {t.shell.enableSystemAlertsTitle}
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                        {systemNotifPermission === 'denied'
                          ? t.shell.systemAlertsBlocked
                          : isIosBrowser() && !isStandalonePwa()
                            ? t.shell.systemAlertsIosHint
                            : t.shell.enableSystemAlertsDesc}
                      </p>
                    </div>
                  </div>
                  {systemNotifPermission !== 'denied' && systemNotifPermission !== 'unsupported' && (
                    <button
                      type="button"
                      onClick={() => void enableSystemNotifications()}
                      className="w-full py-2 px-3 rounded-xl glass-accent text-xs font-semibold min-h-[40px]"
                    >
                      {t.shell.enableSystemAlertsBtn}
                    </button>
                  )}
                </div>
              )}

              {notifications.length === 0 ? (
                <p className="text-sm text-[var(--text-secondary)] py-8 text-center">
                  {t.shell.noNotifications}
                </p>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-2xl glass-subtle p-3.5 flex items-start justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">{n.title}</p>
                      {n.body && <p className="text-xs text-[var(--text-secondary)] mt-1">{n.body}</p>}
                      <p className="text-[11px] text-[var(--text-muted)] mt-2 tabular-nums">
                        {formatDateTimeLocalized(n.created_at, language)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void deleteNotification(n.id).catch((err) => {
                          pushToast({
                            title: err instanceof Error ? err.message : t.shell.clearNotificationsError,
                            tone: 'error',
                          });
                        });
                      }}
                      className="min-w-[28px] min-h-[28px] rounded-xl flex items-center justify-center text-[var(--text-muted)] hover:text-rose-600 dark:hover:text-rose-300 hover:bg-white/50 dark:hover:bg-white/10 transition-colors shrink-0"
                      aria-label={t.shell.removeNotification}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 lg:pl-[18rem] pb-28 lg:pb-10">
        {onlineTogether && (
          <div className="glass-soft border-x-0 border-t-0 px-4 sm:px-8 py-2.5 text-xs sm:text-sm text-[var(--accent-primary)] flex items-center justify-between gap-4">
            <span className="font-medium truncate">
              {formatTemplate(t.shell.onlineTogetherBanner, { name: partnerName || t.common.partner })}
            </span>
            {ENABLE_PRIVATE_CHAT && route !== 'chat' && (
              <button
                onClick={() => navigate('chat')}
                className="font-semibold underline underline-offset-4 whitespace-nowrap shrink-0"
              >
                {t.shell.openChat}
              </button>
            )}
          </div>
        )}
        <div className="max-w-6xl mx-auto px-4 sm:px-8 py-6 sm:py-8">{children}</div>
      </main>

      {/* Mobile Floating iOS 27 Liquid Glass Bottom Dock */}
      <div
        className={`lg:hidden fixed bottom-0 left-0 right-0 z-40 px-4 pb-dock-safe pointer-events-none transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
          navVisible ? 'translate-y-0' : 'translate-y-[calc(100%+2.5rem)]'
        }`}
      >
        <nav
          aria-label={t.nav.mobileNav}
          aria-hidden={!navVisible}
          className={`max-w-md mx-auto rounded-[28px] glass-dock p-1.5 ${
            navVisible ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          <div className="grid grid-cols-5 items-center gap-1">
            {primaryNav.slice(0, 4).map((item) => {
              const Icon = item.icon;
              const active = route === item.route;
              return (
                <button
                  key={item.route}
                  onClick={() => navigate(item.route)}
                  className={`flex flex-col items-center justify-center rounded-[22px] h-12 min-h-[44px] px-1 transition-all ${
                    active
                      ? 'glass-soft text-[var(--accent-primary)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-5 h-5 shrink-0" />
                  <span className="text-[10px] font-medium mt-0.5 truncate max-w-[68px]">
                    {item.shortLabel || item.label}
                  </span>
                </button>
              );
            })}
            <button
              onClick={() => setMoreOpen(true)}
              className={`flex flex-col items-center justify-center rounded-[22px] h-12 min-h-[44px] px-1 transition-all ${
                secondaryNav.some((s) => s.route === route) || primaryNav.slice(4).some((p) => p.route === route)
                  ? 'glass-soft text-[var(--accent-primary)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <MoreHorizontal className="w-5 h-5 shrink-0" />
              <span className="text-[10px] font-medium mt-0.5 truncate max-w-[68px]">{t.nav.universe}</span>
            </button>
          </div>
        </nav>
      </div>

      {/* Mobile "Universe" Liquid Glass Bottom Sheet */}
      {moreOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/30 backdrop-blur-sm flex items-end"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="w-full rounded-t-[32px] glass-drawer border-t p-5 pb-[calc(env(safe-area-inset-bottom,0px)+2rem)] max-h-[82dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-[var(--text-muted)]/40 mx-auto mb-4" />
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-display text-2xl font-semibold">{couple?.name || t.nav.ourUniverse}</h2>
                <p className="text-xs text-[var(--text-secondary)]">{user?.display_name}</p>
              </div>
              <button
                onClick={() => setMoreOpen(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-2xl glass-subtle"
                aria-label={t.nav.closeMenu}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {[...primaryNav.slice(4), ...secondaryNav].map((item) => {
                const Icon = item.icon;
                const active = route === item.route;
                return (
                  <button
                    key={item.route}
                    onClick={() => {
                      navigate(item.route);
                      setMoreOpen(false);
                    }}
                    className={`flex items-center gap-3 p-3.5 rounded-2xl text-left min-h-[52px] transition-all ${
                      active
                        ? 'glass-soft text-[var(--accent-primary)] font-semibold'
                        : 'glass-subtle text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="w-5 h-5 shrink-0" />
                    <span className="text-sm font-medium truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
