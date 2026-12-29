import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Check, Copy, Languages, LogOut, Moon, Shield, Sun, Trash2, Unlink, Upload } from 'lucide-react';
import { AVATAR_PRESETS, THEME_OPTIONS } from '../components/Stickers';
import { useLanguage } from '../context/LanguageContext';
import { useUniverse } from '../context/UniverseContext';
import { formatTemplate, LANGUAGES } from '../i18n';
import { api } from '../lib/api';
import {
  isIosBrowser,
  isStandalonePwa,
  showSystemNotification,
  syncWebPushSubscription,
  unsubscribeWebPush,
} from '../lib/notifications';
import type { ThemePreset } from '../types/app';

export function SettingsPage() {
  const {
    backendMode,
    user,
    couple,
    partner,
    settings,
    setSessionBundle,
    applyThemeLocally,
    systemNotifPermission,
    enableSystemNotifications,
    pushToast,
  } = useUniverse();
  const { language, setLanguage, t } = useLanguage();

  const [displayName, setDisplayName] = useState(user?.display_name || '');
  const [nickname, setNickname] = useState(user?.nickname || '');
  const [birthday, setBirthday] = useState(user?.birthday || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatar_url || AVATAR_PRESETS[0].url);

  const [spaceName, setSpaceName] = useState(couple?.name || '');
  const [togetherSince, setTogetherSince] = useState(couple?.together_since || '');
  const [anniversaryDate, setAnniversaryDate] = useState(couple?.anniversary_date || '');

  const [invitations, setInvitations] = useState<
    Array<{ id: string; code: string; expires_at: string; used_count: number; is_revoked: boolean }>
  >([]);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRecoveryPhrase, setNewRecoveryPhrase] = useState('');
  const [confirmUnpair, setConfirmUnpair] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [pushStatus, setPushStatus] = useState<{
    subscriptionCount: number;
    appleCount: number;
    vapidConfigured: boolean;
  } | null>(null);
  const [pushSyncError, setPushSyncError] = useState<string | null>(null);
  const [syncingPush, setSyncingPush] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshPushStatus = useCallback(async () => {
    const status = await api.getPushStatus();
    if (status) setPushStatus(status);
  }, []);

  useEffect(() => {
    void refreshPushStatus();
  }, [refreshPushStatus, systemNotifPermission]);

  useEffect(() => {
    setDisplayName(user?.display_name || '');
    setNickname(user?.nickname || '');
    setBirthday(user?.birthday || '');
    setBio(user?.bio || '');
    if (user?.avatar_url) setAvatarUrl(user.avatar_url);
  }, [user]);

  useEffect(() => {
    setSpaceName(couple?.name || '');
    setTogetherSince(couple?.together_since || '');
    setAnniversaryDate(couple?.anniversary_date || '');
  }, [couple]);

  const loadInvites = useCallback(async () => {
    if (!couple) return;
    try {
      const list = await api.getInvitations();
      setInvitations(list);
    } catch {
      // silent
    }
  }, [couple]);

  useEffect(() => {
    void loadInvites();
  }, [loadInvites]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const bundle = await api.updateProfile({
        display_name: displayName,
        nickname: nickname || null,
        birthday: birthday || null,
        bio,
        avatar_url: avatarUrl,
      });
      setSessionBundle(bundle);
      pushToast({ title: t.settings.profileUpdatedToast, tone: 'rose' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.settings.profileSaveError, tone: 'error' });
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const uploaded = await api.uploadMedia(file);
      setAvatarUrl(uploaded.signed_url);
      const bundle = await api.updateProfile({
        display_name: displayName,
        nickname: nickname || null,
        birthday: birthday || null,
        bio,
        avatar_url: backendMode === 'supabase' ? uploaded.storage_path : uploaded.signed_url,
      });
      setSessionBundle(bundle);
      pushToast({ title: t.settings.avatarUpdatedToast, tone: 'rose' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.settings.avatarUploadError, tone: 'error' });
    }
  };

  const handleSaveCouple = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const bundle = await api.updateCouple({
        name: spaceName,
        together_since: togetherSince,
        anniversary_date: anniversaryDate,
      });
      setSessionBundle(bundle);
      pushToast({ title: t.settings.coupleSavedToast, tone: 'rose' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.settings.coupleError, tone: 'error' });
    }
  };

  const handleThemeChange = async (theme: ThemePreset, dark: boolean) => {
    applyThemeLocally(theme, dark);
    try {
      const bundle = await api.updateSettings({
        theme_preset: theme,
        dark_mode: dark,
        notifications_enabled: settings?.notifications_enabled ?? true,
        sound_enabled: settings?.sound_enabled ?? true,
      });
      setSessionBundle(bundle);
    } catch {
      // silent
    }
  };

  const handleToggleAccountNotifications = async () => {
    if (!settings) return;
    const nextEnabled = !settings.notifications_enabled;
    try {
      const bundle = await api.updateSettings({
        theme_preset: settings.theme_preset,
        dark_mode: settings.dark_mode,
        notifications_enabled: nextEnabled,
        sound_enabled: settings.sound_enabled,
      });
      setSessionBundle(bundle);
      if (nextEnabled) {
        await syncWebPushSubscription();
      } else {
        await unsubscribeWebPush();
      }
    } catch {
      // silent
    }
  };

  const handleResyncPushDevice = async () => {
    setSyncingPush(true);
    setPushSyncError(null);
    try {
      const res = await syncWebPushSubscription({ forceResubscribe: true });
      await refreshPushStatus();
      if (res.ok) {
        pushToast({ title: t.settings.notifPushSyncedToast, tone: 'rose' });
      } else {
        setPushSyncError(res.error || t.settings.notifPushSyncError);
        pushToast({ title: res.error || t.settings.notifPushSyncError, tone: 'error' });
      }
    } finally {
      setSyncingPush(false);
    }
  };

  const handleEnableSystemNotifications = async () => {
    setPushSyncError(null);
    const perm = await enableSystemNotifications();
    if (perm === 'granted') {
      if (settings && !settings.notifications_enabled) {
        try {
          const bundle = await api.updateSettings({
            theme_preset: settings.theme_preset,
            dark_mode: settings.dark_mode,
            notifications_enabled: true,
            sound_enabled: settings.sound_enabled,
          });
          setSessionBundle(bundle);
        } catch {
          // silent
        }
      }
      const syncRes = await syncWebPushSubscription();
      await refreshPushStatus();
      if (!syncRes.ok) {
        setPushSyncError(syncRes.error || t.settings.notifPushSyncError);
        pushToast({ title: syncRes.error || t.settings.notifPushSyncError, tone: 'error' });
        return;
      }
      await showSystemNotification({
        title: t.settings.notifTestTitle,
        body: t.settings.notifTestBody,
        tag: `olu-test-${Date.now()}`,
      });
      pushToast({ title: t.settings.notifEnabledToast, tone: 'rose' });
    } else if (perm === 'denied') {
      pushToast({ title: t.settings.notifBlockedToast, tone: 'error' });
    }
  };

  const handleSendTestNotification = async (delayMs = 0) => {
    setPushSyncError(null);
    const syncRes = await syncWebPushSubscription();
    await refreshPushStatus();
    if (!syncRes.ok) {
      setPushSyncError(syncRes.error || t.settings.notifPushSyncError);
      pushToast({ title: syncRes.error || t.settings.notifPushSyncError, tone: 'error' });
      return;
    }

    try {
      let result = await api.sendTestPushNotification({
        title: t.settings.notifTestTitle,
        body: t.settings.notifTestBody,
        delayMs,
      });
      if (delayMs > 0 && result.scheduled) {
        pushToast({ title: t.settings.notifTestBgScheduledToast, tone: 'rose' });
        return;
      }
      if ((result.sent ?? 0) > 0) {
        pushToast({ title: t.settings.notifTestSentToast, tone: 'rose' });
        return;
      }

      // If Apple APNs rejected a stale/mismatched token, automatically re-subscribe once and retry.
      const firstErr = result.errors?.[0];
      if (firstErr && [400, 403, 404, 410].includes(firstErr.statusCode ?? 0)) {
        const retrySync = await syncWebPushSubscription({ forceResubscribe: true });
        await refreshPushStatus();
        if (retrySync.ok) {
          result = await api.sendTestPushNotification({
            title: t.settings.notifTestTitle,
            body: t.settings.notifTestBody,
            delayMs,
          });
          if ((result.sent ?? 0) > 0) {
            pushToast({ title: t.settings.notifTestSentToast, tone: 'rose' });
            return;
          }
        }
      }

      const finalErr = result.errors?.[0];
      const errDetail = finalErr
        ? ` (${finalErr.statusCode ?? 'ERR'}: ${finalErr.message})`
        : '';
      setPushSyncError(`${t.settings.notifPushFailedToast}${errDetail}`);
      pushToast({ title: t.settings.notifPushFailedToast, tone: 'error' });
    } catch (err) {
      const message = err instanceof Error ? err.message : t.settings.notifPushFailedToast;
      setPushSyncError(message);
      pushToast({ title: message, tone: 'error' });
    }
  };

  const handleCreateInvite = async () => {
    try {
      await api.createInvitation();
      await loadInvites();
      pushToast({ title: t.settings.inviteGeneratedToast });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.settings.inviteError, tone: 'error' });
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      pushToast({ title: t.settings.passwordUpdatedToast });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.settings.passwordError, tone: 'error' });
    }
  };

  const handleUpdateRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.updateRecoveryPhrase(currentPassword, newRecoveryPhrase);
      setNewRecoveryPhrase('');
      pushToast({ title: t.settings.phraseUpdatedToast });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.settings.phraseError, tone: 'error' });
    }
  };

  const handleLeaveSpace = async () => {
    try {
      const bundle = await api.leaveCoupleSpace();
      setConfirmUnpair(false);
      setSessionBundle(bundle);
      pushToast({ title: t.settings.leftSpaceToast });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.settings.leaveError, tone: 'error' });
    }
  };

  const handleSignOut = async () => {
    await api.logout();
    setSessionBundle({ backendMode, user: null, couple: null, members: [], settings: null });
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE' || deletingAccount) return;
    setDeletingAccount(true);
    try {
      await api.deleteAccount();
      setConfirmDeleteOpen(false);
      setDeleteConfirmText('');
      setSessionBundle({ backendMode, user: null, couple: null, members: [], settings: null });
      pushToast({ title: t.settings.deletedAccountToast });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t.settings.deleteAccountError,
        tone: 'error',
      });
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <p className="text-xs font-medium text-[var(--accent-primary)]">{t.settings.eyebrow}</p>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold mt-1">{t.settings.title}</h1>
      </div>

      {/* Language Selection (English & Burmese only) */}
      <section className="rounded-[30px] glass-surface p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Languages className="w-5 h-5 text-[var(--accent-primary)] mt-1 shrink-0" />
          <div>
            <h2 className="font-display text-2xl font-semibold">{t.settings.languageTitle}</h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">{t.settings.languageSub}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:w-64 shrink-0">
          {LANGUAGES.map((opt) => {
            const active = language === opt.code;
            return (
              <button
                key={opt.code}
                type="button"
                onClick={() => setLanguage(opt.code)}
                aria-pressed={active}
                className={`px-4 py-2.5 rounded-2xl text-sm font-medium transition-all min-h-[44px] ${
                  active
                    ? 'glass-accent font-semibold'
                    : 'glass-subtle text-[var(--text-primary)] hover:bg-white/60 dark:hover:bg-white/10'
                }`}
              >
                {opt.nativeLabel}
              </button>
            );
          })}
        </div>
      </section>

      {/* System Notifications */}
      <section className="rounded-[30px] glass-surface p-6 sm:p-7 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <Bell className="w-5 h-5 text-[var(--accent-primary)] mt-1 shrink-0" />
            <div>
              <h2 className="font-display text-2xl font-semibold">{t.settings.notificationsTitle}</h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                {t.settings.notificationsSub}
              </p>
              <p className="text-xs font-semibold mt-2 text-[var(--text-primary)]">
                {systemNotifPermission === 'granted'
                  ? t.settings.notifStatusGranted
                  : systemNotifPermission === 'denied'
                    ? t.settings.notifStatusDenied
                    : systemNotifPermission === 'unsupported'
                      ? t.settings.notifStatusUnsupported
                      : t.settings.notifStatusDefault}
              </p>
              {pushStatus && (
                <p className="text-[11px] text-[var(--text-secondary)] mt-1 leading-relaxed">
                  {pushStatus.subscriptionCount > 0
                    ? formatTemplate(
                        pushStatus.appleCount > 0 ? t.settings.notifPushReadyApple : t.settings.notifPushReady,
                        { count: String(pushStatus.subscriptionCount) }
                      )
                    : t.settings.notifPushMissing}
                </p>
              )}
              {isIosBrowser() && !isStandalonePwa() && (
                <p className="text-[11px] text-[var(--accent-primary)] mt-1.5 leading-relaxed font-medium">
                  {t.shell.systemAlertsIosHint}
                </p>
              )}
              {pushSyncError && (
                <p className="text-[11px] text-rose-600 dark:text-rose-300 mt-1.5 leading-relaxed font-medium">
                  {pushSyncError}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {systemNotifPermission === 'granted' ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleSendTestNotification(0)}
                  className="px-4 py-2.5 rounded-2xl glass-accent text-xs font-semibold min-h-[44px] whitespace-nowrap"
                >
                  {t.settings.notifTestBtn}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSendTestNotification(5000)}
                  className="px-4 py-2.5 rounded-2xl glass-subtle hover:bg-white/60 dark:hover:bg-white/10 text-xs font-semibold min-h-[44px] whitespace-nowrap"
                >
                  {t.settings.notifTestBgBtn}
                </button>
                <button
                  type="button"
                  disabled={syncingPush}
                  onClick={() => void handleResyncPushDevice()}
                  className="px-4 py-2.5 rounded-2xl glass-subtle hover:bg-white/60 dark:hover:bg-white/10 text-xs font-semibold min-h-[44px] whitespace-nowrap disabled:opacity-60"
                >
                  {t.settings.notifReconnectBtn}
                </button>
                {settings && (
                  <button
                    type="button"
                    onClick={handleToggleAccountNotifications}
                    className={`px-4 py-2.5 rounded-2xl text-xs font-semibold min-h-[44px] whitespace-nowrap ${
                      settings.notifications_enabled
                        ? 'glass-soft text-[var(--accent-primary)]'
                        : 'glass-subtle text-[var(--text-secondary)]'
                    }`}
                  >
                    {settings.notifications_enabled ? t.settings.notifActiveLabel : t.settings.notifPausedLabel}
                  </button>
                )}
              </>
            ) : systemNotifPermission !== 'unsupported' ? (
              <button
                type="button"
                disabled={systemNotifPermission === 'denied'}
                onClick={handleEnableSystemNotifications}
                className="px-4 py-2.5 rounded-2xl glass-accent text-xs font-semibold min-h-[44px] whitespace-nowrap disabled:opacity-50"
              >
                {t.settings.notifEnableBtn}
              </button>
            ) : null}
          </div>
        </div>
      </section>

      {/* Theme & Dark Mode */}
      <section className="rounded-[30px] glass-surface p-6 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-semibold">{t.settings.appearanceTitle}</h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">{t.settings.appearanceSub}</p>
          </div>

          <button
            onClick={() => handleThemeChange(settings?.theme_preset || 'blush-cream', !settings?.dark_mode)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl glass-subtle text-sm font-medium min-h-[44px] self-start"
          >
            {settings?.dark_mode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{settings?.dark_mode ? t.settings.switchToLight : t.settings.switchToDark}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {THEME_OPTIONS.map((opt) => {
            const active = (settings?.theme_preset || 'blush-cream') === opt.id;
            return (
              <button
                key={opt.id}
                onClick={() => handleThemeChange(opt.id, Boolean(settings?.dark_mode))}
                className={`rounded-2xl p-3.5 text-left transition-all ${
                  active ? 'glass-soft text-[var(--accent-primary)]' : 'glass-subtle'
                }`}
              >
                <div className="flex items-center gap-1.5 mb-2">
                  <span className="w-4 h-4 rounded-full border border-white/70" style={{ backgroundColor: opt.swatchLight }} />
                  <span className="w-4 h-4 rounded-full" style={{ backgroundColor: opt.swatchAccent }} />
                </div>
                <p className="text-xs font-semibold truncate">{t.themes[opt.id].name}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Profile Customization & Avatars */}
      <form
        onSubmit={handleSaveProfile}
        className="rounded-[30px] glass-surface p-6 sm:p-7 space-y-5"
      >
        <h2 className="font-display text-2xl font-semibold">{t.settings.profileTitle}</h2>

        <div className="flex flex-wrap items-center gap-5">
          <img
            src={avatarUrl}
            alt={t.settings.yourAvatarAlt}
            referrerPolicy="no-referrer"
            className="w-20 h-20 rounded-full object-cover border border-[var(--border-hairline)] bg-[var(--bg-subtle)]"
          />
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {AVATAR_PRESETS.map((preset) => (
                <button
                  type="button"
                  key={preset.url}
                  onClick={() => setAvatarUrl(preset.url)}
                  className={`p-1 rounded-full border-2 ${
                    avatarUrl === preset.url ? 'border-[var(--accent-primary)]' : 'border-transparent'
                  }`}
                >
                  <img
                    src={preset.url}
                    alt={t.avatars[preset.id]}
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-full object-cover"
                  />
                </button>
              ))}
              {couple && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleAvatarUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-hairline)] text-xs font-medium"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{t.settings.uploadPhoto}</span>
                  </button>
                </>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)]">{t.settings.avatarHint}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              {t.settings.displayName}
            </label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-2xl glass-input px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              {t.settings.coupleNickname}
            </label>
            <input
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder={t.settings.nicknamePlaceholder}
              className="w-full rounded-2xl glass-input px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              {t.settings.birthday}
            </label>
            <input
              type="date"
              value={birthday}
              onChange={(e) => setBirthday(e.target.value)}
              className="w-full rounded-2xl glass-input px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
            {t.settings.shortBio}
          </label>
          <input
            type="text"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder={t.settings.bioPlaceholder}
            className="w-full rounded-2xl glass-input px-3.5 py-2.5 text-sm"
          />
        </div>

        <button
          type="submit"
          className="px-5 py-2.5 rounded-2xl glass-accent text-sm font-semibold min-h-[44px]"
        >
          {t.settings.saveProfile}
        </button>
      </form>

      {/* Couple Space Settings & Invitations */}
      {couple && (
        <section className="rounded-[30px] glass-surface p-6 sm:p-7 space-y-6">
          <form onSubmit={handleSaveCouple} className="space-y-4">
            <h2 className="font-display text-2xl font-semibold">{t.settings.coupleDetailsTitle}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  {t.settings.spaceName}
                </label>
                <input
                  type="text"
                  required
                  value={spaceName}
                  onChange={(e) => setSpaceName(e.target.value)}
                  className="w-full rounded-2xl glass-input px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  {t.settings.togetherSince}
                </label>
                <input
                  type="date"
                  required
                  value={togetherSince}
                  onChange={(e) => setTogetherSince(e.target.value)}
                  className="w-full rounded-2xl glass-input px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  {t.settings.anniversaryDate}
                </label>
                <input
                  type="date"
                  required
                  value={anniversaryDate}
                  onChange={(e) => setAnniversaryDate(e.target.value)}
                  className="w-full rounded-2xl glass-input px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-2xl glass-accent text-sm font-semibold min-h-[44px]"
            >
              {t.settings.updateDatesBtn}
            </button>
          </form>

          <div className="pt-6 border-t border-[var(--border-subtle-line)]">
            <div className="flex items-center justify-between gap-4 mb-3">
              <div>
                <h3 className="text-base font-semibold">{t.settings.pairingInvitesTitle}</h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  {partner
                    ? formatTemplate(t.settings.pairedWith, {
                        name: partner.profile?.display_name || t.common.partner,
                      })
                    : t.settings.generateSingleUse}
                </p>
              </div>
              {!partner && (
                <button
                  onClick={handleCreateInvite}
                  className="px-4 py-2 rounded-2xl glass-subtle text-xs font-semibold"
                >
                  {t.settings.newInviteCode}
                </button>
              )}
            </div>

            {invitations.length > 0 && (
              <div className="space-y-2">
                {invitations.map((inv) => (
                  <div
                    key={inv.id}
                    className="rounded-2xl glass-subtle px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div>
                      <span className="font-mono-tabular text-sm font-semibold">{inv.code}</span>
                      <span className="ml-3 text-xs text-[var(--text-secondary)]">
                        {inv.used_count > 0
                          ? t.settings.statusUsed
                          : inv.is_revoked
                            ? t.settings.statusRevoked
                            : t.settings.statusActive}
                      </span>
                    </div>
                    {!inv.is_revoked && inv.used_count === 0 && (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={async () => {
                            await navigator.clipboard.writeText(inv.code);
                            setCopiedCode(inv.code);
                            window.setTimeout(() => setCopiedCode(null), 1500);
                          }}
                          className="text-xs font-medium text-[var(--accent-primary)] inline-flex items-center gap-1"
                        >
                          {copiedCode === inv.code ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedCode === inv.code ? t.common.copied : t.common.copy}</span>
                        </button>
                        <button
                          onClick={async () => {
                            await api.revokeInvitation(inv.id);
                            await loadInvites();
                          }}
                          className="text-xs text-rose-600 hover:underline"
                        >
                          {t.settings.revoke}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Security, Account Recovery & Backend Info */}
      <section className="rounded-[30px] glass-surface p-6 sm:p-7 space-y-6">
        <div className="flex items-center gap-2">
          <Shield className="w-5 h-5 text-[var(--accent-primary)]" />
          <h2 className="font-display text-2xl font-semibold">{t.settings.securityTitle}</h2>
        </div>

        <form onSubmit={handleChangePassword} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              {t.settings.currentPassword}
            </label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-2xl glass-input px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              {t.settings.newPassword}
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-2xl glass-input px-3.5 py-2.5 text-sm"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2.5 rounded-2xl glass-subtle text-sm font-semibold min-h-[44px]"
          >
            {t.settings.updatePasswordBtn}
          </button>
        </form>

        {backendMode === 'local-server' && (
          <form onSubmit={handleUpdateRecovery} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                {t.settings.updatePhraseLabel}
              </label>
              <input
                type="text"
                required
                minLength={6}
                value={newRecoveryPhrase}
                onChange={(e) => setNewRecoveryPhrase(e.target.value)}
                placeholder={t.settings.newPhrasePlaceholder}
                className="w-full rounded-2xl glass-input px-3.5 py-2.5 text-sm"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2.5 rounded-2xl glass-subtle text-sm font-semibold min-h-[44px]"
            >
              {t.settings.updatePhraseBtn}
            </button>
          </form>
        )}

        <div className="pt-4 border-t border-[var(--border-subtle-line)] text-xs text-[var(--text-secondary)]">
          <p className="font-semibold text-[var(--text-primary)]">
            {t.settings.activeBackendLabel}{' '}
            {backendMode === 'supabase' ? t.settings.backendSupabase : t.settings.backendLocal}
          </p>
          {backendMode === 'local-server' && (
            <p className="mt-1 leading-relaxed">
              {t.settings.supabaseHintPrefix} <code className="font-mono-tabular">VITE_SUPABASE_URL</code>{' '}
              {t.settings.supabaseHintAnd} <code className="font-mono-tabular">VITE_SUPABASE_ANON_KEY</code>{' '}
              {t.settings.supabaseHintMid} <code className="font-mono-tabular">supabase/schema.sql</code>{' '}
              {t.settings.supabaseHintSuffix}
            </p>
          )}
        </div>

        {/* Unpair & Sign Out */}
        <div className="pt-4 border-t border-[var(--border-subtle-line)] flex flex-wrap items-center justify-between gap-4">
          {couple && (
            <div>
              {!confirmUnpair ? (
                <button
                  type="button"
                  onClick={() => setConfirmUnpair(true)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl border border-rose-300/80 glass-subtle text-rose-600 dark:text-rose-300 text-xs font-semibold min-h-[44px]"
                >
                  <Unlink className="w-4 h-4" />
                  <span>{t.settings.unpairBtn}</span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-rose-600 dark:text-rose-300 font-medium">{t.settings.leaveConfirmQuestion}</span>
                  <button
                    type="button"
                    onClick={handleLeaveSpace}
                    className="px-3.5 py-2 rounded-2xl bg-rose-600 text-white text-xs font-semibold"
                  >
                    {t.settings.confirmLeaveBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmUnpair(false)}
                    className="px-3 py-2 rounded-2xl glass-subtle text-xs"
                  >
                    {t.common.cancel}
                  </button>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl glass-subtle text-sm font-medium min-h-[44px]"
          >
            <LogOut className="w-4 h-4" />
            <span>{t.common.signOut}</span>
          </button>
        </div>

        {/* Permanent Account Deletion */}
        <div className="pt-5 border-t border-[var(--border-subtle-line)]">
          <div className="rounded-3xl border border-rose-300/80 dark:border-rose-900/70 bg-rose-50/55 dark:bg-rose-950/30 backdrop-blur-md p-4 sm:p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-rose-700 dark:text-rose-300">
                  {t.settings.deleteAccountTitle}
                </h3>
                <p className="text-xs text-rose-700/85 dark:text-rose-300/85 mt-1 leading-relaxed">
                  {t.settings.deleteAccountDesc}
                </p>
              </div>
              {!confirmDeleteOpen && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(true)}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{t.settings.deleteAccountBtn}</span>
                </button>
              )}
            </div>

            {confirmDeleteOpen && (
              <div className="pt-3 border-t border-rose-200 dark:border-rose-900/60 space-y-3">
                <div>
                  <label className="block text-xs font-medium text-rose-700 dark:text-rose-300 mb-1.5">
                    {t.settings.deleteConfirmLabel}
                  </label>
                  <input
                    type="text"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder={t.settings.deleteConfirmPlaceholder}
                    className="w-full sm:max-w-xs rounded-2xl glass-input border-rose-300/80 dark:border-rose-800 px-3.5 py-2 text-sm text-[var(--text-primary)] font-mono-tabular"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={deleteConfirmText.trim().toUpperCase() !== 'DELETE' || deletingAccount}
                    onClick={handleDeleteAccount}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors disabled:opacity-50 min-h-[44px]"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{deletingAccount ? t.settings.deletingAccountBtn : t.settings.confirmDeleteBtn}</span>
                  </button>
                  <button
                    type="button"
                    disabled={deletingAccount}
                    onClick={() => {
                      setConfirmDeleteOpen(false);
                      setDeleteConfirmText('');
                    }}
                    className="px-4 py-2.5 rounded-2xl glass-subtle text-xs font-medium min-h-[44px]"
                  >
                    {t.common.cancel}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
